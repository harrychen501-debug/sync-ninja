import AVFoundation
import Accelerate
import CoreML

/// One block spans 384 playhead positions. Context on either side keeps
/// predictions stable at seeks and across the seams between adjacent blocks.
struct VocalBlock {
    let share: [Float] // estimated vocal RMS / original RMS, for djay's channel meter
    let rms: [Float]   // original-file vocal RMS, for Serato's fader gains
}

/// Confined to a utility queue. No recording, microphone, output device,
/// connection to the DJ engine, or intermediate audio files.
final class VocalExtractor {
    private static let rate = 44_100.0, size = 4096, hop = 1024, bins = 1024
    private static let frames = 512, pad = 64
    static let count = frames - 2 * pad
    private let model: MLModel
    private let fft: FFTSetup
    private static let hann: [Float] = {
        let step: Double = (2.0 * Double.pi) / Double(size)
        return (0..<size).map { index -> Float in
            let angle: Double = Double(index) * step
            return Float(0.5 - 0.5 * cos(angle))
        }
    }()
    enum Failure: Error { case invalidAudio, unavailable, invalidOutput }

    init(modelURL: URL) throws {
        let compiled = try MLModel.compileModel(at: modelURL)
        defer { try? FileManager.default.removeItem(at: compiled) }
        let config = MLModelConfiguration()
        config.computeUnits = .all
        model = try MLModel(contentsOf: compiled, configuration: config)
        guard let setup = vDSP_create_fftsetup(12, FFTRadix(kFFTRadix2)) else { throw Failure.unavailable }
        fft = setup
    }
    deinit { vDSP_destroy_fftsetup(fft) }

    /// Seek directly to the requested chunk, with zero padding at both ends.
    /// Use the system's sample rate converter for 48/96 kHz recordings.
    private func read(_ url: URL, block: Int) throws -> (AVAudioPCMBuffer, Int, Int) {
        let file = try AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false)
        let format = file.processingFormat, rate = format.sampleRate
        let length = file.length
        guard (8_000...384_000).contains(rate), (1...2).contains(format.channelCount),
              (0...10000).contains(block), length > 0 else { throw Failure.invalidAudio }
        let position = block * Self.count
        let available = min(Double(length) / rate, 86400) * Self.rate
        let count = min(Self.count, Int(ceil(available / Double(Self.hop))) - position)
        guard count > 0 else { throw Failure.invalidAudio }
        let first = (position - Self.pad) * Self.hop - Self.size / 2
        let leading = max(0, -first)
        let capacity = (Self.frames - 1) * Self.hop + Self.size - leading
        file.framePosition = AVAudioFramePosition((Double(max(0, first)) * rate / Self.rate).rounded())
        guard let target = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Self.rate,
                                          channels: format.channelCount, interleaved: false),
              let output = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: AVAudioFrameCount(capacity)) else {
            throw Failure.invalidAudio
        }
        if rate == Self.rate {
            try file.read(into: output, frameCount: AVAudioFrameCount(min(Int64(capacity), length - file.framePosition)))
        } else {
            guard let converter = AVAudioConverter(from: format, to: target),
                  let input = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 32768) else {
                throw Failure.invalidAudio
            }
            var error: NSError?
            let status = converter.convert(to: output, error: &error) { needed, state in
                let n = min(Int64(input.frameCapacity), Int64(needed), length - file.framePosition)
                guard n > 0 else { state.pointee = .endOfStream; return nil }
                do { try file.read(into: input, frameCount: AVAudioFrameCount(n)) }
                catch { state.pointee = .endOfStream; return nil }
                guard input.frameLength > 0 else { state.pointee = .endOfStream; return nil }
                state.pointee = .haveData
                return input
            }
            guard status != .error else { throw error ?? Failure.invalidAudio as Error }
        }
        guard output.frameLength > 0, output.floatChannelData != nil else { throw Failure.invalidAudio }
        let usable = (leading + Int(output.frameLength) - Self.size/2 + Self.hop-1) / Self.hop - Self.pad
        guard usable > 0 else { throw Failure.invalidAudio }
        return (output, leading, min(usable, count))
    }

    private func magnitudes(_ url: URL, block: Int) throws -> (MLMultiArray, Int) {
        let (audio, leading, count) = try read(url, block: block)
        let n = Self.size, h = Self.hop, width = Self.bins, frames = Self.frames
        let data = try MLMultiArray(shape: [2, NSNumber(value: frames), NSNumber(value: width)], dataType: .float32)
        let values = data.dataPointer.assumingMemoryBound(to: Float.self)
        let channels = Int(audio.format.channelCount)
        var samples = [Float](repeating: 0, count: (frames-1)*h+n)
        var frame = [Float](repeating: 0, count: n)
        let scratch = UnsafeMutablePointer<Float>.allocate(capacity: n)
        defer { scratch.deallocate() }
        var split = DSPSplitComplex(realp: scratch, imagp: scratch.advanced(by: n/2))
        let size = vDSP_Length(n)
        // vDSP's packed real transform has twice the amplitude of an STFT.
        var scale: Float = 0.5
        for channel in 0..<channels {
            let raw = audio.floatChannelData![channel]
            for i in 0..<Int(audio.frameLength) {
                let x = raw[i]
                samples[i+leading] = x.isFinite ? min(4, max(-4, x)) : 0
            }
            samples.withUnsafeBufferPointer { signal in
                for i in 0..<frames {
                    let row = values.advanced(by: (channel * frames + i) * width)
                    vDSP_vmul(signal.baseAddress!.advanced(by: i*h), 1, Self.hann, 1, &frame, 1, size)
                    frame.withUnsafeBytes { bytes in
                        vDSP_ctoz(bytes.bindMemory(to: DSPComplex.self).baseAddress!, 2, &split, 1, size/2)
                    }
                    vDSP_fft_zrip(fft, &split, 1, 12, FFTDirection(FFT_FORWARD))
                    split.imagp[0] = 0 // omit Nyquist
                    vDSP_zvabs(&split, 1, row, 1, vDSP_Length(width))
                    vDSP_vsmul(row, 1, &scale, row, 1, vDSP_Length(width))
                }
            }
        }
        if channels == 1 {
            values.advanced(by: frames * width).update(from: values, count: frames * width)
        }
        return (data, count)
    }

    func analyze(_ url: URL, block: Int) throws -> VocalBlock {
        let (magnitude, count) = try magnitudes(url, block: block)
        let features = try MLDictionaryFeatureProvider(dictionary: ["magnitude": magnitude])
        let result = try model.prediction(from: features)
        func mask(_ name: String) throws -> MLMultiArray {
            guard let a = result.featureValue(for: name)?.multiArrayValue, a.dataType == .float32,
                  a.shape == magnitude.shape, a.strides == magnitude.strides else { throw Failure.invalidOutput }
            return a
        }
        let v = try mask("vocals"), a = try mask("accompaniment")
        return withExtendedLifetime((v, a, magnitude)) {
            let vocal = v.dataPointer.assumingMemoryBound(to: Float.self)
            let backing = a.dataPointer.assumingMemoryBound(to: Float.self)
            let mix = magnitude.dataPointer.assumingMemoryBound(to: Float.self)
            var share = [Float](repeating: 0, count: count), rms = share
            // Parseval energy of a Hann-windowed stereo frame. The factors
            // for the two channels and the negative frequencies cancel out.
            let normalization = Float(Self.size * Self.size) * 0.375
            for i in 0..<count {
                var total: Float = 0, voice: Float = 0
                for channel in 0...1 {
                    let offset = ((channel * Self.frames) + i + Self.pad) * Self.bins
                    for j in offset..<(offset+Self.bins) {
                        let energy = mix[j] * mix[j]
                        let numerator = vocal[j] * vocal[j]
                        let gate = numerator / max(1e-12, numerator + backing[j] * backing[j])
                        total += energy
                        voice += energy * gate * gate
                    }
                }
                guard voice.isFinite, total > 1e-5 else { continue }
                share[i] = min(1, sqrt(voice / total))
                rms[i] = sqrt(voice / normalization)
            }
            return VocalBlock(share: share, rms: rms)
        }
    }
}

/// The controller may ask for positions only on tracks resolved by LocalMedia.
/// Replace the queue on every seek or deck change. A single worker prevents
/// background inference on four decks from competing for rendering resources.
final class VocalAnalysis {
    private struct Source {
        let url: URL
        let fingerprint: String
    }
    private struct Job: Equatable {
        let token: Int
        let block: Int
    }
    private let queue = DispatchQueue(label: "syncninja.vocal-mask", qos: .utility)
    private let emit: ([String: Any]) -> Void
    private var sources: [Int: Source] = [:]
    private var waiting: [Job] = []
    private var processing = false
    private var generation = 0
    private var extractor: VocalExtractor? // worker-only
    private var cache: [String: VocalBlock] = [:] // worker-only
    private let modelURL: URL?

    init(modelURL: URL? = Bundle.main.url(forResource: "VocalMask", withExtension: "mlmodel"),
         emit: @escaping ([String: Any]) -> Void) {
        self.modelURL = modelURL
        self.emit = emit
    }
    func register(_ token: Int, url: URL, fingerprint: String) {
        sources[token] = Source(url: url, fingerprint: fingerprint)
        if sources.count > 32, let oldest = sources.keys.min() { sources[oldest] = nil }
    }
    func reset() {
        generation &+= 1
        sources.removeAll()
        waiting.removeAll()
    }
    func update(_ requests: [[String: Any]]) {
        waiting = requests.prefix(12).compactMap { row in
            guard let token = row["token"] as? Int, let block = row["block"] as? Int,
                  (0...10000).contains(block), sources[token] != nil else { return nil }
            return Job(token: token, block: block)
        }
        advance()
    }
    private func advance() {
        guard !processing, let job = waiting.first else { return }
        guard let file = sources[job.token] else {
            waiting.removeFirst()
            advance()
            return
        }
        processing = true
        let epoch = generation
        queue.async { [self] in
            let result: VocalBlock? = autoreleasepool {
                let key = file.fingerprint + "|" + String(job.block)
                if let cached = cache[key] { return cached }
                guard let url = modelURL else { return nil }
                do {
                    if extractor == nil { extractor = try VocalExtractor(modelURL: url) }
                    guard let block = try extractor?.analyze(file.url, block: job.block) else { return nil }
                    if cache.count >= 48, let first = cache.keys.first { cache[first] = nil }
                    cache[key] = block
                    return block
                } catch { return nil }
            }
            DispatchQueue.main.async { [self] in
                processing = false
                if epoch == generation, waiting.contains(job) {
                    waiting.removeAll { $0 == job }
                    var value: [String: Any] = ["token": job.token, "block": job.block]
                    if let result {
                        value["share"] = result.share
                        value["rms"] = result.rms
                    }
                    emit(value)
                }
                advance()
            }
        }
    }
}
