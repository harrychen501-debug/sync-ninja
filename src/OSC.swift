import Foundation
import Darwin

/// A new session owns each binding, even when Darwin reuses the descriptor.
/// The receiver's public lifecycle and callbacks stay on the main thread.
final class OSCReceiver {
    private var session: OSCSession?

    func start(port: UInt16, onBatch: @escaping ([[Any]]) -> Void, onError: @escaping (String) -> Void) {
        if !Thread.isMainThread {
            DispatchQueue.main.async { [weak self] in
                self?.start(port: port, onBatch: onBatch, onError: onError)
            }
            return
        }
        stop()
        guard port > 0 else { onError("OSC port must be between 1 and 65535."); return }

        let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
        guard fd >= 0 else { onError("Could not create the OSC receiver."); return }
        guard fcntl(fd, F_SETFL, O_NONBLOCK) != -1 else {
            Darwin.close(fd)
            onError("Could not configure the OSC receiver.")
            return
        }
        // Leave SO_REUSEPORT off: two listeners would silently split OSC data.
        var size: Int32 = 512 * 1024
        while size >= 128 * 1024 {
            if setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &size, socklen_t(MemoryLayout<Int32>.size)) == 0 { break }
            size /= 2
        }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = port.bigEndian
        address.sin_addr = in_addr(s_addr: INADDR_LOOPBACK.bigEndian)
        let result = withUnsafePointer(to: &address) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard result == 0 else {
            let code = errno
            Darwin.close(fd)
            onError(code == EADDRINUSE ? "OSC port \(port) is already in use." :
                    "Cannot listen on OSC port \(port) (\(String(cString: strerror(code)))).")
            return
        }

        let listening = OSCSession(fd: fd)
        session = listening
        listening.run(onBatch: onBatch, onError: onError)
    }

    func stop() {
        if !Thread.isMainThread {
            DispatchQueue.main.async { [weak self] in self?.stop() }
            return
        }
        session?.stop()
        session = nil
    }
}

private final class OSCSession {
    private let io = DispatchQueue(label: "syncninja.osc", qos: .userInitiated)
    private var socketFD: Int32
    private var timer: DispatchSourceTimer?
    private var buffer = [UInt8](repeating: 0, count: 65_536)
    private let lock = NSLock()
    private var pending = [[Any]]()
    private var frames = 0
    private var stopped = false // Main thread only.
    private static let limit = 1024

    init(fd: Int32) { socketFD = fd }
    deinit { closeSocket() }

    func run(onBatch: @escaping ([[Any]]) -> Void, onError: @escaping (String) -> Void) {
        // Keep draining UDP during a resize, an AppKit tracking loop or a slow
        // WebKit transaction. Neither parsing nor the socket waits for the UI.
        let source = DispatchSource.makeTimerSource(queue: io)
        source.schedule(deadline: .now(), repeating: .nanoseconds(16_666_667), leeway: .milliseconds(1))
        source.setEventHandler { [weak self] in
            guard let self, self.socketFD >= 0 else { return }
            var batch = [[Any]]()
            let error = self.drain(self.socketFD, into: &batch)
            if !batch.isEmpty { self.enqueue(batch, onBatch: onBatch) }
            if let error {
                self.closeSocket()
                let reason = String(cString: strerror(error))
                DispatchQueue.main.async { [weak self] in
                    guard self?.stopped == false else { return }
                    onError("OSC reception interrupted (\(reason)).")
                }
            }
        }
        timer = source
        source.activate()
    }

    private func enqueue(_ batch: [[Any]], onBatch: @escaping ([[Any]]) -> Void) {
        // A single main-queue task takes the latest mailbox contents. During
        // normal playback every message (including scratch samples) survives.
        let post = lock.withLock {
            pending.append(contentsOf: batch)
            frames += 1
            if frames > 2 || pending.count > Self.limit {
                pending = Self.coalesced(pending)
            }
            return frames == 1
        }
        guard post else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self, !self.stopped else { return }
            let messages = self.lock.withLock {
                defer { self.pending = []; self.frames = 0 }
                return self.pending
            }
            if !messages.isEmpty { onBatch(messages) }
        }
    }

    private static func coalesced(_ batch: [[Any]]) -> [[Any]] {
        // Reduce only a backlog. Keep the most recent value of every address
        // in wire order, plus recent load/unload and transport edges. This
        // prevents replaying seconds of obsolete playheads on restoration.
        var seen = Set<String>(), result = [[Any]](), edges = 0
        for row in batch.reversed() {
            guard let path = row.first as? String else { continue }
            let edge = path.contains("/song/") || path.hasSuffix("/playing") ||
                path.hasSuffix("/active") || path.hasSuffix("/mute") || path.hasSuffix("/solo")
            if !seen.insert(path).inserted {
                guard edge, edges < 128 else { continue }
                edges += 1
            }
            // Reserve space for snapshots sent ahead of a large stream of
            // other addresses. The title is often sent only once per load.
            if batch.count > limit && result.count >= limit - 256 && !edge &&
                !path.contains("/playback/") && !path.hasSuffix("/meter") &&
                !path.hasSuffix("Fader") && !path.hasSuffix("/crossfader") { continue }
            result.append(row)
            if result.count == limit { break }
        }
        return result.reversed()
    }

    func stop() {
        stopped = true
        // Synchronous release allows an immediate stop/start on the same
        // port. The worker never calls main.sync, even on a socket error.
        io.sync { closeSocket() }
    }

    private func closeSocket() {
        timer?.cancel()
        timer = nil
        if socketFD >= 0 { Darwin.close(socketFD); socketFD = -1 }
    }

    private func drain(_ fd: Int32, into batch: inout [[Any]]) -> Int32? {
        buffer.withUnsafeMutableBytes { bytes in
            // Bound a drain turn even if a sender is faster than the decoder.
            for _ in 0..<1024 {
                let count = recv(fd, bytes.baseAddress, bytes.count, 0)
                if count < 0 {
                    let code = errno
                    if code == EAGAIN || code == EWOULDBLOCK { break }
                    if code == EINTR { continue }
                    return code
                }
                if count > 0 {
                    let data = UnsafeRawBufferPointer(rebasing: bytes[..<count])
                    DJayOSC.decode(data, into: &batch)
                }
                if batch.count >= 2048 { break }
            }
            return nil
        }
    }
}

private enum DJayOSC {
    // Scheduling remains djay's job. Expand bundles in wire order and skip
    // their 8-byte NTP time tags, including the OSC "immediate" time tag.
    static func decode(_ packet: UnsafeRawBufferPointer, into out: inout [[Any]], depth: Int = 0) {
        guard depth <= 8, packet.count >= 8, packet.count % 4 == 0 else { return }
        if packet[0] == 35 {
            guard packet.count >= 16, packet.starts(with: "#bundle\0".utf8) else { return }
            var index = 16
            while index + 4 <= packet.count {
                let length = Int(UInt32(bigEndian: packet.loadUnaligned(fromByteOffset: index, as: UInt32.self)))
                index += 4
                guard length >= 8, length % 4 == 0, length <= packet.count - index else { return }
                let element = UnsafeRawBufferPointer(rebasing: packet[index..<(index + length)])
                decode(element, into: &out, depth: depth + 1)
                index += length
            }
            return
        }
        guard packet.starts(with: "/djay/".utf8) else { return }
        var pos = 0
        func nextString(max: Int) -> String? {
            let begin = pos
            let limit = min(begin + max + 1, packet.count)
            while pos < limit && packet[pos] != 0 { pos += 1 }
            guard pos < limit else { return nil }
            let end = pos
            pos = (pos + 4) & ~3
            guard pos <= packet.count else { return nil }
            return String(bytes: packet[begin..<end], encoding: .utf8)
        }
        guard let path = nextString(max: 160), let types = nextString(max: 33),
              types.hasPrefix(","), types.utf8.count > 1 else { return }

        var values: [Any] = [path]
        for kind in types.utf8.dropFirst() {
            switch kind {
            case 105, 102: // i, f
                guard pos + 4 <= packet.count else { return }
                let word = UInt32(bigEndian: packet.loadUnaligned(fromByteOffset: pos, as: UInt32.self))
                pos += 4
                if kind == 105 {
                    values.append(Int(Int32(bitPattern: word)))
                } else {
                    let number = Float(bitPattern: word)
                    guard number.isFinite else { return }
                    values.append(Double(number))
                }
            case 104, 100: // h, d
                guard pos + 8 <= packet.count else { return }
                let word = UInt64(bigEndian: packet.loadUnaligned(fromByteOffset: pos, as: UInt64.self))
                pos += 8
                if kind == 104 {
                    values.append(Int64(bitPattern: word))
                } else {
                    let number = Double(bitPattern: word)
                    guard number.isFinite else { return }
                    values.append(number)
                }
            case 115, 83: // s, S
                guard let value = nextString(max: 8192) else { return }
                values.append(unescape(value))
            case 84, 70: // T, F
                values.append(kind == 84)
            default: return
            }
        }
        if pos == packet.count { out.append(values) }
    }

    /// djay's documented ASCII escapes match Cocoa's non-lossy ASCII encoding,
    /// e.g. Ti\353sto or \u4e2d. Some senders octal-escape UTF-8 bytes instead.
    private static func unescape(_ value: String) -> String {
        guard value.utf8.contains(92) else { return value }
        let bytes = Array(value.utf8)
        var decoded = [UInt8]()
        var i = 0
        while i < bytes.count {
            if bytes[i] == 92 {
                guard i + 3 < bytes.count, (48...51).contains(bytes[i+1]),
                      (48...55).contains(bytes[i+2]), (48...55).contains(bytes[i+3]) else { break }
                decoded.append(((bytes[i+1]-48) << 6) | ((bytes[i+2]-48) << 3) | (bytes[i+3]-48))
                i += 4
            } else {
                decoded.append(bytes[i])
                i += 1
            }
        }
        if i == bytes.count, let text = String(bytes: decoded, encoding: .utf8) { return text }
        // Use NSString explicitly: Swift String's fast ASCII initializer can
        // return the original escaped text even with .nonLossyASCII selected.
        if let text = NSString(data: Data(bytes), encoding: String.Encoding.nonLossyASCII.rawValue) {
            return text as String
        }
        return value
    }
}
