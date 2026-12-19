"""Convert Deezer Spleeter's pinned 2stems checkpoint to a Core ML mask pair.

Build-time only. No TensorFlow, pip, or network at playback. The unet geometry
and tensor order below follow deezer/spleeter's MIT-licensed 2stems.json and
model/functions/unet.py. See src/Spleeter-LICENSE.txt. We need mask energies,
not separated audio, so stop at the two sigmoids before inverse synthesis.
"""
from array import array
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from struct import pack
import sys
import tarfile

SHA256 = 'f3a90b39dd2874269e8b05a48a86745df897b848c61f3958efc80a39152bd692'
FRAMES, BINS = 512, 1024


def read_int(stream):
    n = 0
    for shift in range(0, 64, 7):
        b = stream.read(1)[0]
        n |= (b & 127) << shift
        if b < 128:
            return n
    raise ValueError('bad varint')


def tensors(archive):
    # Read only the two data members of this exact release. Its LevelDB index
    # consists of one uncompressed, prefix-coded block of BundleEntryProtos.
    with open(archive, 'rb') as source:
        digest = sha256()
        for chunk in iter(lambda: source.read(1 << 20), b''):
            digest.update(chunk)
        if digest.hexdigest() != SHA256:
            raise ValueError('Unexpected Spleeter checkpoint SHA-256')
        source.seek(0)
        with tarfile.open(fileobj=source, mode='r:gz') as tf:
            data = memoryview(tf.extractfile('model.data-00000-of-00001').read())
            table = BytesIO(tf.extractfile('model.index').read())
    result, key = {}, b''
    while True:
        shared, extra, size = (read_int(table) for _ in range(3))
        key = key[:shared] + table.read(extra)
        entry = BytesIO(table.read(size))
        if not key:
            continue
        if key == b'global_step':
            break
        if entry.read(3) != b'\x08\x01\x12':
            raise ValueError('expected float32 shape')
        shape = BytesIO(entry.read(read_int(entry)))
        dims = []
        while shape.read(1):
            dim = BytesIO(shape.read(read_int(shape)))
            if dim.read(1) != b'\x08':
                raise ValueError('missing dimension')
            dims.append(read_int(dim))
        offset = 0
        tag = read_int(entry)
        if tag == 32:
            offset, tag = read_int(entry), read_int(entry)
        if tag != 40:
            raise ValueError('missing tensor size')
        size = read_int(entry)
        result[key.decode()] = (tuple(dims), data[offset:offset + size])
    return result


# A small encoder for the fields used in Core ML's NeuralNetwork.proto.
# Length-delimited fields cover strings, submessages, packed arrays and bytes.
def varint(n):
    return bytes([128 | (n & 127)]) + varint(n >> 7) if n >= 128 else bytes([n])


def field(n, value):
    if isinstance(value, int):
        return varint(n * 8) + varint(value)
    if isinstance(value, float):
        return varint(n * 8 + 5) + pack('<f', value)
    if isinstance(value, str):
        value = value.encode()
    return varint(n * 8 + 2) + varint(len(value)) + value


def feature(name):
    shape = b''.join(field(1, v) for v in (2, FRAMES, BINS))
    return field(1, name) + field(3, field(5, shape + field(2, 65568)))  # FLOAT32


def weights(params, name):
    dims, values = params[name]
    if name.endswith('/bias'):
        return field(2, pack('<%de' % dims[0], *values.cast('f')))
    if len(dims) == 1:
        return field(1, values.tobytes())
    # TF HWIO -> Core ML OIHW. For transpose kernels HWOI -> IOHW.
    h, w, a, b = dims
    source = array('f', values.tobytes())
    result = array('f', [0]) * len(source)
    for i in range(h * w):
        plane = source[i*a*b:(i+1)*a*b]
        for j in range(b):
            offset = j*a*h*w + i
            result[offset:offset+a*h*w:h*w] = plane[j::b]
    # FP16 kernels halve the unpacked app size. Retain full precision for
    # batch statistics. Pack in slices to bound Python allocations.
    return field(2, b''.join(pack('<%de' % len(block), *block)
                             for block in (result[i:i+32768] for i in range(0, len(result), 32768))))


def unet(params, stem, index):
    layers = bytearray()

    def add(kind, inputs, output, config):
        name = stem + '_' + output if output else stem
        connections = b''.join(field(2, i) for i in inputs)
        layers.extend(field(1, field(1, name) + connections + field(3, name) + field(kind, config)))
        return name

    def key(prefix, slot):
        return prefix + ('_%d' % slot if slot else '') + '/'

    def conv(x, i, up=False):
        name = key('conv2d_transpose', index*6+i) if up else key('conv2d', index*7+i)
        size, _, a, b = params[name+'kernel'][0]
        stride, dilation = (1, 2) if size == 4 else (2, 1)
        config = field(1, a if up else b) + field(2, b if up else a) + field(10, 1)
        config += field(20, size)*2 + field(30, stride)*2 + field(40, dilation)*2
        config += field(51, b'') + field(60, int(up)) + field(70, 1)  # SAME, bias
        config += field(90, weights(params, name+'kernel')) + field(91, weights(params, name+'bias'))
        return add(100, [x], ('up' if up else 'down') + str(i), config)

    def norm(x, i):
        name = key('batch_normalization', index*12+i)
        config = field(1, params[name+'gamma'][0][0]) + field(10, 0.001)
        for n, suffix in enumerate(('gamma', 'beta', 'moving_mean', 'moving_variance'), 15):
            config += field(n, weights(params, name+suffix))
        return add(160, [x], 'bn'+str(i), config)

    x = 'magnitude'
    skips = []
    for i in range(6):
        x = conv(x, i)
        # Both skip paths and the bottleneck consume the raw convolution.
        if i < 5:
            skips.append(x)
            x = add(130, [norm(x, i)], 'leaky'+str(i), field(15, field(1, 0.2)))
    for i in range(6):
        x = add(130, [conv(x, i, up=True)], 'relu'+str(i), field(10, b''))
        x = norm(x, i+6)
        if skips:
            x = add(320, [skips.pop(), x], 'join'+str(i), b'')
    add(130, [conv(x, 6)], '', field(40, b''))
    return layers


def convert(archive, dest):
    params = tensors(archive)
    desc = field(1, feature('magnitude'))
    network = bytearray()
    for index, stem in enumerate(('vocals', 'accompaniment')):
        desc += field(10, feature(stem))
        network.extend(unet(params, stem, index))
    Path(dest).write_bytes(field(1, 4) + field(2, desc) + field(500, bytes(network)))


if __name__ == '__main__':
    convert(*sys.argv[1:])
