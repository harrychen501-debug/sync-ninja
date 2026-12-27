import Foundation

struct LampColor: Hashable, Codable {
    let red, green, blue: UInt8
    init(_ red:UInt8, _ green:UInt8, _ blue:UInt8) { self.red=red; self.green=green; self.blue=blue }
    static let honey = LampColor(255,148,60)
    var hex:String {String(format:"#%02X%02X%02X",red,green,blue)}
}

// Wire format reference: https://github.com/DTTerastar/daybetter_ble#protocol-notes
enum P06C {
    static func crc(_ packet: Data) -> UInt16 {
        var check:UInt16 = .max
        for byte in packet {
            check ^= UInt16(byte)
            for _ in 0..<8 { check = (check >> 1) ^ ((check & 1) == 1 ? 0xa001 : 0) }
        }
        return check
    }
    private static func make(_ code: UInt8, _ body: [UInt8]) -> Data {
        var packet = Data([160,code,UInt8(body.count+3)] + body)
        let check = crc(packet)
        withUnsafeBytes(of:check.littleEndian) { packet.append(contentsOf:$0) }
        return packet
    }
    static let segments = Array(UInt8(1)...20)
    static func power(_ on:Bool)->Data {make(0x11,[on ? 1 : 0])}
    static let status = make(0x10,[0])
    static let music = make(0x12,[0xa0,0x05,0x02])
    static let solid = make(0x12,[0xc8])
    // Each P06C color command addresses an explicit, nonempty set of zones.
    // Only generate addresses owned by this model, never arbitrary user input.
    static func color(_ rgb: LampColor, zones: [UInt8] = segments) -> Data? {
        guard !zones.isEmpty, zones.count <= segments.count,
              Set(zones).count == zones.count, zones.allSatisfy(segments.contains) else { return nil }
        return make(4,[rgb.red, rgb.green, rgb.blue] + zones.sorted())
    }
    static func brightness(_ value:Int)->Data {make(3,[UInt8(min(100,max(1,value)))] + segments)}
    // 107-byte snapshot from this 20-zone lamp. Do not treat the shorter
    // acknowledgement notifications as state. RGB is the stored first zone.
    static func decode(_ data: Data) -> LightState? {
        let bytes = [UInt8](data)
        guard bytes.count == 107, bytes.prefix(3).elementsEqual([0xa1,0x10,0x69]),
              crc(data) == 0, bytes[3] <= 1, bytes[6] <= 100 else { return nil }
        return LightState(on:bytes[3] == 1, rgb:LampColor(bytes[11],bytes[12],bytes[13]),
                          brightness:max(1,Int(bytes[6])), music:bytes[4] == 0xa0)
    }
}

struct LightState: Equatable, Codable {
    var on = true
    var rgb = LampColor.honey
    var brightness = 30
    var music = false

}

// The controller sends colors in physical address order. Bound the number of
// distinct colors in motion. A hand-painted scene can take all 20 colors.
struct GlowTarget: Equatable {
    enum Mode: String { case zones, music, off }
    let mode: Mode
    let brightness: Int
    let pixels: [LampColor]
    static let off = GlowTarget(mode: .off, brightness: 1, pixels: [])

    private init(mode: Mode, brightness: Int, pixels: [LampColor]) {
        self.mode = mode
        self.brightness = brightness
        self.pixels = pixels
    }
    static func parse(_ message: [String: Any]) -> GlowTarget? {
        guard let raw = message["mode"] as? String, let mode = Mode(rawValue: raw) else { return nil }
        if mode == .off { return .off }
        guard let gain = message["gain"] as? NSNumber,
              CFGetTypeID(gain) != CFBooleanGetTypeID(),
              (1...100).contains(gain.intValue), gain.doubleValue == Double(gain.intValue) else { return nil }
        if mode == .music { return GlowTarget(mode: .music, brightness: gain.intValue, pixels: []) }
        guard let values = message["pixels"] as? [String], values.count == P06C.segments.count,
              Set(values).count <= (message["kind"] as? String == "paint" ? P06C.segments.count : 4) else { return nil }
        var pixels = [LampColor]()
        for hex in values {
            guard hex.utf8.count == 7, hex.first == "#", hex.dropFirst().allSatisfy({ $0.isHexDigit }),
                  let n = UInt32(hex.dropFirst(), radix: 16) else { return nil }
            pixels.append(LampColor(UInt8(n >> 16), UInt8((n >> 8) & 255), UInt8(n & 255)))
        }
        return GlowTarget(mode: mode, brightness: gain.intValue, pixels: pixels)
    }

    func frames(after last: GlowTarget?, initiallyOn: Bool? = nil) -> [Data] {
        if mode == .off { return last?.mode == .off ? [] : [P06C.power(false)] }
        let powerUp = last?.mode == .off || (last == nil && initiallyOn != true)
        var frames: [Data] = powerUp ? [P06C.power(true)] : []
        let changed = last?.mode != mode
        if changed && mode == .zones { frames.append(P06C.solid) }
        if changed || last?.brightness != brightness {
            frames.append(P06C.brightness(brightness))
            // DayBetter needs both sensitivity and effect parameters each time.
            if mode == .music { frames.append(P06C.music) }
        }
        guard mode == .zones else { return frames }
        var groups = [LampColor: [UInt8]]()
        for (i, rgb) in pixels.enumerated() where changed || last?.pixels[i] != rgb {
            groups[rgb, default: []].append(P06C.segments[i])
        }
        // Send the leading edge before retiring the tail. Deterministic order
        // matters for a head that moves one address per frame.
        for (rgb, zones) in groups.sorted(by: { lhs, rhs in
            let l = max(lhs.key.red, lhs.key.green, lhs.key.blue)
            let r = max(rhs.key.red, rhs.key.green, rhs.key.blue)
            return l == r ? lhs.value[0] < rhs.value[0] : l > r
        }) {
            if let frame = P06C.color(rgb, zones: zones) { frames.append(frame) }
        }
        return frames
    }
}

// Nothing is committed until every write was acknowledged. During a batch
// there is only one replaceable destination, even during a fast scratch.
struct GlowOutbox {
    private(set) var last: GlowTarget?
    private(set) var target: GlowTarget?
    private(set) var batch: GlowTarget?
    private(set) var packets: [Data] = []
    private(set) var writing = false

    mutating func offer(_ state: GlowTarget) {
        if state.mode == .off && batch?.mode != .off { cancel() }
        target = state
    }
    mutating func freeze() {
        // Finish an acknowledged color batch as a coherent still image.
        // A mode switch or an explicit power-off may still preempt it.
        target = nil
    }
    mutating func cancel() {
        target = nil
        if batch != nil { last = nil }
        batch = nil
        packets.removeAll()
    }
    mutating func next(initiallyOn: Bool?) -> Data? {
        guard !writing else { return nil }
        if batch == nil, let goal = target {
            target = nil
            packets = goal.frames(after: last, initiallyOn: initiallyOn)
            if !packets.isEmpty { batch = goal }
        }
        guard !packets.isEmpty else { return nil }
        writing = true
        return packets.removeFirst()
    }
    mutating func acknowledged() -> GlowTarget? {
        guard writing else { return nil }
        writing = false
        guard packets.isEmpty, let done = batch else { return nil }
        last = done
        batch = nil
        return done
    }
}
