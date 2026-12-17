// Local-only Swift adaptation of serato-connect 1.4.6 (Chris Le, MIT).
// See SeratoRemote-LICENSE.txt. Serato owns activation. The only messages
// sent after the Remote pairing exchange are heartbeat replies and read-only
// status registrations. No transport, mixer or library controls.
import Foundation
import Network
import dnssd
import CryptoKit

final class SeratoRemote {
    typealias Event = (String, [Any]) -> Void
    private var active: RemoteListener?
    let deviceID: String

    init(deviceID: String? = nil) {
        let defaults = UserDefaults.standard, key = "syncninja.remote.deviceID"
        let existing = defaults.string(forKey: key)
        let id = [deviceID, existing].compactMap { $0 }.first { UUID(uuidString:$0) != nil }
            ?? UUID().uuidString.lowercased()
        if existing != id { defaults.set(id, forKey:key) }
        self.deviceID = id
    }

    func start(_ event: @escaping (String, [Any]) -> Void) {
        dispatchPrecondition(condition:.onQueue(.main))
        stop()
        let listener = RemoteListener(id:deviceID)
        active = listener
        listener.run { [weak self, weak listener] path, args in
            DispatchQueue.main.async { [weak self, weak listener] in
                guard let listener, self?.active === listener else { return }
                event(path, args)
            }
        }
    }

    func stop() {
        let old = active
        active = nil
        old?.stop()
    }

    deinit { stop() }
}

// One listener outlives the two parallel streams. Serato can reconnect its
// status stream without disturbing its heartbeat, or vice versa.
private final class RemoteListener {
    private let io = DispatchQueue(label:"syncninja.serato.remote",qos:.userInitiated)
    private let id: String
    private var sink: SeratoRemote.Event?
    private var listener: NWListener?
    private var publisher: DNSServiceRef?
    private var hostRecord: DNSServiceRef?
    private var streams = [ObjectIdentifier:RemoteStream]()
    private var state = ""
    private var watchdog: DispatchSourceTimer?
    private var lastInput = DispatchTime.now()

    init(id:String) { self.id = id }

    func run(_ sink: @escaping SeratoRemote.Event) {
        io.async {
            self.sink = sink
            let tcp = NWProtocolTCP.Options()
            tcp.noDelay = true
            tcp.enableKeepalive = true
            tcp.keepaliveIdle = 20
            tcp.keepaliveInterval = 5
            tcp.keepaliveCount = 3
            let params = NWParameters(tls:nil, tcp:tcp)
            params.requiredLocalEndpoint = .hostPort(host:.ipv4(.loopback), port:.any)
            params.requiredInterfaceType = .loopback
            do {
                let server = try NWListener(using:params)
                self.listener = server
                server.stateUpdateHandler = { [weak self,weak server] state in
                    guard let self, let server, self.listener === server else { return }
                    switch state {
                    case .ready:
                        guard let port = server.port else { self.fail(); return }
                        if self.publisher == nil { self.advertise(port) }
                    case .failed: self.fail()
                    default: break
                    }
                }
                server.newConnectionHandler = { [weak self] connection in
                    guard let self, self.listener != nil, self.streams.count < 8,
                          case .hostPort(.ipv4(let addr), _) = connection.endpoint,
                          addr == .loopback else { connection.cancel(); return }
                    self.accept(connection)
                }
                server.start(queue:self.io)
            } catch { self.fail() }
        }
    }

    // Same local-only A + SRV records as dns-sd -lo -P. Keeping both refs
    // here lets mDNSResponder withdraw them even if the app exits abruptly.
    private func advertise(_ port: NWEndpoint.Port) {
        let host = "sync-ninja.local."
        let full = "SYNC NINJA @ " + ProcessInfo.processInfo.hostName
        let name = full.utf8.count <= 63 ? full : "SYNC NINJA @ Local"
        let local = kDNSServiceInterfaceIndexLocalOnly
        let context = Unmanaged.passUnretained(self).toOpaque()
        var address: DNSServiceRef?
        guard DNSServiceCreateConnection(&address) == 0, let address else { fail(); return }
        hostRecord = address
        var record: DNSRecordRef?
        var ip = INADDR_LOOPBACK.bigEndian
        let registered = DNSServiceRegisterRecord(address, &record, UInt32(kDNSServiceFlagsUnique),
            local, host, UInt16(kDNSServiceType_A), UInt16(kDNSServiceClass_IN), 4, &ip, 0,
            { _,_,_,error,owner in RemoteListener.checkDNS(error,owner) },context)
        guard registered == 0, DNSServiceSetDispatchQueue(address,io) == 0 else { fail(); return }

        var service: DNSServiceRef?
        let advertised = DNSServiceRegister(&service,0,local,name,"_SeratoIOSRemote._tcp","local.",
            host,port.rawValue.bigEndian,0,nil,
            { _,_,error,_,_,_,owner in RemoteListener.checkDNS(error,owner) },context)
        guard advertised == 0, let service else { fail(); return }
        publisher = service
        guard DNSServiceSetDispatchQueue(service,io) == 0 else { fail(); return }
        status("ready")
    }

    private static func checkDNS(_ error:DNSServiceErrorType, _ context:UnsafeMutableRawPointer?) {
        guard error != 0, let context else { return }
        // Callbacks and deallocation both run on the listener's serial queue.
        let owner = Unmanaged<RemoteListener>.fromOpaque(context).takeUnretainedValue()
        owner.io.async { [weak owner] in
            guard let owner, owner.listener != nil else { return }
            owner.fail()
        }
    }

    private func accept(_ connection:NWConnection) {
        let key = ObjectIdentifier(connection)
        let stream = RemoteStream(id:id, connection:connection)
        streams[key] = stream
        connection.stateUpdateHandler = { [weak self] state in
            guard let self, let stream = self.streams[key] else { return }
            switch state {
            case .ready:
                if self.state != "paired" { self.status("available") }
                self.read(stream)
            case .failed, .cancelled: self.disconnect(stream)
            default: break
            }
        }
        connection.start(queue:io)
    }

    private func read(_ stream: RemoteStream) {
        stream.connection.receive(minimumIncompleteLength:1, maximumLength:65536) { [weak self,weak stream] data,_,last,error in
            guard let self, let stream, self.streams[stream.key] === stream else { return }
            if let data {
                self.lastInput = .now()
                let ok = stream.consume(data) { path,args in
                    if path == "paired" { self.status(path) }
                    else { self.sink?(path,args) }
                }
                if stream.deactivated { self.dropPeer(); return }
                if !ok { self.disconnect(stream); return }
                if stream.receivesPings && self.watchdog == nil { self.watchHeartbeat() }
            }
            if last || error != nil { self.disconnect(stream) }
            else { self.read(stream) }
        }
    }

    private func watchHeartbeat() {
        // Serato sends pings about every 10 seconds, even on paused decks.
        // Do not treat a static playhead or a surviving status feed as loss.
        let timer = DispatchSource.makeTimerSource(queue:io)
        timer.schedule(deadline:.now()+40,repeating:10,leeway:.seconds(1))
        timer.setEventHandler { [weak self] in
            guard let self, DispatchTime.now() >= self.lastInput + 35 else { return }
            self.dropPeer()
        }
        watchdog = timer
        timer.activate()
    }

    private func disconnect(_ stream:RemoteStream) {
        guard streams.removeValue(forKey:stream.key) != nil else { return }
        stream.connection.cancel()
        if streams.isEmpty { watchdog?.cancel(); watchdog = nil }
        if streams.isEmpty || (stream.paired && !streams.values.contains(where:{ $0.paired })) {
            status("offline")
        }
    }

    // Manual deactivation applies to both channels. Keep the advert alive,
    // but never request reconnection or activate a device on the user's behalf.
    private func dropPeer() {
        watchdog?.cancel()
        watchdog = nil
        for stream in streams.values { stream.connection.cancel() }
        streams.removeAll()
        status("offline")
    }

    private func status(_ next:String) {
        guard state != next else { return }
        state = next
        sink?(next,[])
    }

    private func fail() { status("failed"); close() }
    func stop() { io.sync { close() } }
    private func close() {
        sink = nil
        if let service = publisher { DNSServiceRefDeallocate(service) }
        publisher = nil
        if let address = hostRecord { DNSServiceRefDeallocate(address) }
        hostRecord = nil
        listener?.cancel()
        listener = nil
        dropPeer()
    }
}

private final class RemoteStream {
    let connection: NWConnection
    var key: ObjectIdentifier { ObjectIdentifier(connection) }
    private let id: String
    private var input = Data()
    private var introduced = false
    private(set) var receivesPings = false
    private(set) var deactivated = false
    private(set) var paired = false
    private static let maximum = 1 << 20
    private static let name = "SYNC NINJA"
    private static let subscriptions = [
        "Deck/Playhead","Deck/Song/Title","Deck/Song/Artist","Deck/Song/Filepath","Deck/Song/Valid",
        "Deck/Loop/AutoLoopOn","Deck/Loop/BeatLength","Deck/Loop/LoopRollOn",
        "Video/Deck/Mixer/Upfader","Video/Mixer/Crossfader"
    ].reduce(into: Data()) { $0.append(RemoteOSC.frame("/Register/Status/"+$1)) }

    init(id:String, connection:NWConnection) { self.id = id; self.connection = connection }

    func consume(_ data:Data, event:SeratoRemote.Event) -> Bool {
        // Search only the new bytes and enough overlap for a split delimiter.
        var from = max(input.startIndex,input.endIndex-RemoteOSC.delimiter.count+1)
        input.append(data)
        while let edge = input.range(of:RemoteOSC.delimiter, in:from..<input.endIndex) {
            let size = edge.lowerBound-input.startIndex
            guard size <= Self.maximum else { return false }
            if size > 0 {
                let messages = input[input.startIndex..<edge.lowerBound].withUnsafeBytes { RemoteOSC.decode($0) }
                for (path,args) in messages {
                    switch path {
                    case "/Ping":
                        receivesPings = true
                        send(RemoteOSC.frame("/Ping"))
                    case "/StreamMgmt/Authorize/Request":
                        guard let nonce = args.compactMap({ $0 as? Data }).first, nonce.count == 16 else { return false }
                        // Protocol constant and response format from the MIT Remote client.
                        let suffix = Data([0xd2,0x5d,0xb2,0x61,0xa4,0x41,0x1b,0xc1,0xf3,0x78,0x8f,0x57,0x72,0x3b,0x89,0x77,0xc5,0x41,0xa4,0xb6,0x19,0xb9,0x4a,0x9a,0x8b,0x45,0xc4,0x6f,0x85,0x11,0xc2,0xf8])
                        let response = Data(Insecure.MD5.hash(data:nonce + suffix))
                        send(RemoteOSC.frame("/StreamMgmt/Authorize/Response",[Self.name,id,response]))
                        introduced = true
                    case "/StreamMgmt/Pairing/Pair":
                        // Only Serato can issue this request after activation.
                        guard introduced else { continue }
                        let reply = RemoteOSC.frame(path,[Self.name,id,1])
                        send(reply + Self.subscriptions)
                        if !paired { paired = true; event("paired",[]) }
                    case "/StreamMgmt/Pairing/StatusChanged":
                        if paired { send(Self.subscriptions) }
                    case "/StreamMgmt/Pairing/UnPair":
                        deactivated = true
                        return false
                    default:
                        if paired && path.hasPrefix("/Status/") { event(path,args) }
                    }
                }
            }
            input.removeSubrange(input.startIndex..<edge.upperBound)
            from = input.startIndex
        }
        return input.count <= Self.maximum+RemoteOSC.delimiter.count
    }

    private func send(_ bytes:Data) {
        connection.send(content:bytes, completion:.contentProcessed { [weak self] error in
            if error != nil { self?.connection.cancel() }
        })
    }
}

private enum RemoteOSC {
    static let delimiter = Data([0x4c,0xaa,0xc2,0xae,0x35,0xb1,0xc4,0x76,0xdb,0x5a,0x64,0x44,0x03,0xbd,0x41,0x70])
    static func frame(_ path:String, _ args:[Any] = []) -> Data {
        var out = Data()
        func word(_ n:Int) {
            withUnsafeBytes(of:UInt32(n).bigEndian) { out.append(contentsOf:$0) }
        }
        func padding() { while out.count % 4 != 0 { out.append(0) } }
        func string(_ s:String) { out.append(contentsOf:s.utf8); out.append(0); padding() }
        string(path)
        string("," + args.map { $0 is String ? "s" : $0 is Int ? "i" : "b" }.joined())
        for arg in args {
            if let s = arg as? String { string(s) }
            else if let n = arg as? Int { word(n) }
            else if let blob = arg as? Data { word(blob.count); out.append(blob); padding() }
        }
        out.append(delimiter)
        return out
    }

    // Serato uses nested, timestamped bundles as well as single packets.
    // Keep indices and argument types exactly as received (including deck 0).
    static func decode(_ p:UnsafeRawBufferPointer, depth:Int = 0) -> [(String,[Any])] {
        guard depth <= 8, p.count >= 8, p.count % 4 == 0 else { return [] }
        var i = 0
        func word() -> UInt32? {
            guard i+4 <= p.count else { return nil }
            defer { i+=4 }
            return UInt32(bigEndian:p.loadUnaligned(fromByteOffset:i,as:UInt32.self))
        }
        func string() -> String? {
            let start = i
            while i < p.count && p[i] != 0 { i+=1 }
            guard i < p.count else { return nil }
            defer { i = (i+4) & ~3 }
            return String(bytes:p[start..<i],encoding:.utf8)
        }
        if p.count >= 16 && p.starts(with:"#bundle\0".utf8) {
            var result = [(String,[Any])]()
            i = 16
            while let size = word() {
                let end = i+Int(size)
                guard size >= 8, size % 4 == 0, end <= p.count else { return [] }
                result += decode(UnsafeRawBufferPointer(rebasing:p[i..<end]), depth:depth+1)
                i = end
            }
            return result
        }
        guard let address = string(), address.first == "/", let tags = string(),
              tags.first == ",", tags.utf8.count < 128 else { return [] }
        var values = [Any]()
        for tag in tags.utf8.dropFirst() {
            switch tag {
            case 105,102:
                guard let raw = word() else { return [] }
                if tag == 105 { values.append(Int(Int32(bitPattern:raw))) }
                else {
                    let f = Float(bitPattern:raw)
                    guard f.isFinite else { return [] }
                    values.append(Double(f))
                }
            case 104,100:
                guard let hi = word(), let lo = word() else { return [] }
                let raw = UInt64(hi) << 32 | UInt64(lo)
                if tag == 104 { values.append(Int64(bitPattern:raw)) }
                else {
                    let d = Double(bitPattern:raw)
                    guard d.isFinite else { return [] }
                    values.append(d)
                }
            case 115,83:
                guard let value = string() else { return [] }
                values.append(value)
            case 98:
                guard let size = word(), i+Int(size) <= p.count else { return [] }
                values.append(Data(p[i..<(i+Int(size))]))
                i = (i+Int(size)+3) & ~3
            case 84,70: values.append(tag == 84)
            case 78,73: values.append(NSNull())
            default: return []
            }
        }
        return i == p.count ? [(address,values)] : []
    }
}
