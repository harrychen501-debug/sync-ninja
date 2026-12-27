import Foundation
import CoreBluetooth

// Created lazily by the controller. Asking for current UI state does not
// initialize CoreBluetooth, request permission, scan, connect or send a frame.
final class GlowCoordinator: NSObject, CBCentralManagerDelegate {
    private struct Choice {
        let identifier: UUID
        let name: String
        let token = UUID().uuidString
    }
    private var choices: [Choice] = []
    private var manager: CBCentralManager?
    private var timer: DispatchWorkItem?
    private var link: GlowTransport?
    private let makeLink: (String, UUID) -> GlowTransport
    private var phase = "idle"
    private var failure = ""
    private var active = ""
    private var session = 0
    private var state: LightState?
    private var waiting = false
    private let publish: ([String: Any]) -> Void
    private let defaults: UserDefaults
    private let key = "Glow.P06C.last"
    private var recent: Choice? {
        guard let record = defaults.dictionary(forKey: key) as? [String: String],
              let raw = record["uuid"], let uuid = UUID(uuidString: raw),
              let name = record["name"], Self.valid(name) else { return nil }
        return Choice(identifier: uuid, name: name)
    }
    private static func valid(_ name: String) -> Bool {
        name.range(of: #"^P06C(?:[_ -][A-Za-z0-9-]{1,18})?$"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    init(defaults: UserDefaults = .standard,
         makeLink: @escaping (String, UUID) -> GlowTransport = { LampLink(name: $0, identifier: $1) },
         publish: @escaping ([String: Any]) -> Void) {
        self.makeLink = makeLink
        self.publish = publish
        self.defaults = defaults
        super.init()
    }

    private func report() {
        var info: [String: Any] = ["phase":phase, "active":active, "error":failure,
            "session":session, "waiting":waiting, "name":link?.name ?? recent?.name ?? "",
            "recent":recent != nil, "choices": choices.map { ["token":$0.token, "name":$0.name] }]
        if let state, phase == "ready" {
            info["on"] = state.on
            info["music"] = state.music
            info["brightness"] = state.brightness
        }
        publish(info)
    }
    func handle(_ data: [String: Any]) {
        guard let op = data["op"] as? String else { return }
        if op == "status" { report(); return }
        guard (data["session"] as? Int) == session else { return }
        switch op {
        case "scan":
            guard link == nil, manager == nil else { return }
            scan()
        case "connect":
            guard link == nil else { return }
            if let token = data["choice"] as? String {
                guard let choice = choices.first(where: { $0.token == token }) else { return }
                select(choice)
            } else if let recent { select(recent) }
        case "disconnect": disconnect()
        case "start", "frame":
            guard let link, phase == "ready", let kind = data["kind"] as? String,
                  ["follow","solid","paint","music"].contains(kind),
                  let scene = GlowTarget.parse(data),
                  (kind == "music") == (scene.mode == .music),
                  scene.mode != .off || kind == "follow" else { return }
            if op == "start" {
                if active != kind { link.replace() }
                active = kind
                waiting = true
                report()
            } else if active != kind { return }
            link.set(scene)
        case "freeze":
            guard phase == "ready", active == "follow" else { return }
            link?.freeze()
            active = ""
            waiting = false
            report()
        case "powerOff":
            guard phase == "ready" else { return }
            active = ""
            waiting = true
            link?.set(.off)
            report()
        default: return
        }
    }
    func disconnect(_ message: String = "", notify: Bool = true) {
        session &+= 1
        closeScanner()
        link?.changed = nil
        link?.snapshot = nil
        link?.delivered = nil
        link?.disconnect()
        link = nil
        state = nil
        active = ""
        waiting = false
        failure = message
        phase = message.isEmpty ? "idle" : "error"
        if notify { report() }
    }

    private func closeScanner() {
        timer?.cancel()
        timer = nil
        if manager?.isScanning == true { manager?.stopScan() }
        manager?.delegate = nil
        manager = nil
        choices.removeAll()
    }
    private func scan() {
        disconnect(notify: false)
        phase = "scanning"
        report()
        manager = CBCentralManager(delegate: self, queue: .main,
            options: [CBCentralManagerOptionShowPowerAlertKey: false])
        limit(50)
    }
    private func limit(_ seconds: Double) {
        timer?.cancel()
        let stamp = session
        let job = DispatchWorkItem { [weak self] in
            guard let self, stamp == self.session, self.manager != nil else { return }
            if self.choices.isEmpty { self.disconnect("未找到灯带，请检查电源并断开其他控制端"); return }
            self.manager?.stopScan()
            self.manager?.delegate = nil
            self.manager = nil
            self.phase = "choose"
            self.report()
        }
        timer = job
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: job)
    }
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        guard manager === central else { return }
        switch central.state {
        case .poweredOn:
            central.scanForPeripherals(withServices: [CBUUID(string:"C06C")])
            limit(12)
        case .unauthorized: disconnect("请在系统设置的「隐私与安全性 → 蓝牙」允许访问")
        case .poweredOff: disconnect("请先打开 Mac 蓝牙")
        case .unsupported: disconnect("这台 Mac 不支持低功耗蓝牙")
        case .resetting: disconnect("蓝牙正在重启，请稍后重试")
        default: break
        }
    }
    func centralManager(_ central: CBCentralManager, didDiscover device: CBPeripheral,
                        advertisementData ad: [String:Any], rssi: NSNumber) {
        guard manager === central, choices.count < 24,
              !choices.contains(where: { $0.identifier == device.identifier }),
              let name = [ad[CBAdvertisementDataLocalNameKey] as? String, device.name]
                .compactMap({ $0 }).first(where: Self.valid) else { return }
        choices.append(Choice(identifier: device.identifier, name: name))
        report()
    }

    private func select(_ choice: Choice) {
        disconnect(notify: false)
        let lamp = makeLink(choice.name, choice.identifier)
        link = lamp
        lamp.snapshot = { [weak self] snapshot in self?.state = snapshot }
        lamp.changed = { [weak self, weak lamp] value in
            guard let self, let lamp, self.link === lamp else { return }
            switch value {
            case .ready:
                self.phase = "ready"
                self.defaults.set(["uuid":choice.identifier.uuidString, "name":choice.name], forKey:self.key)
            case .connecting: self.phase = "connecting"
            case .idle: self.disconnect(); return
            case .failure(let why): self.disconnect(why); return
            }
            self.report()
        }
        lamp.delivered = { [weak self] target in
            guard let self else { return }
            let on = target.mode != .off
            let music = target.mode == .music
            let gain = on ? target.brightness : self.state?.brightness ?? 30
            let changed = self.waiting || self.state?.on != on || self.state?.music != music || self.state?.brightness != gain
            self.waiting = false
            self.state = LightState(on: on, rgb: target.pixels.first ?? self.state?.rgb ?? .honey,
                                    brightness: gain, music: music)
            if changed { self.report() }
        }
        lamp.connect()
    }
}
