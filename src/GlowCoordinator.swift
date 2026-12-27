import Foundation
import CoreBluetooth

// A status request is always passive. On startup and wake, resume() may
// connect a previously selected light if permission has already been granted.
final class GlowCoordinator: NSObject, CBCentralManagerDelegate {
    private struct Choice {
        let identifier: UUID
        let name: String
        let token = UUID().uuidString
    }
    private var choices: [Choice] = []
    private var manager: CBCentralManager?
    private var timer: DispatchWorkItem?
    private var retry: DispatchWorkItem?
    private var attempts = 0
    private var autoInFlight = false
    private let permitted: () -> Bool
    private let later: (Double, DispatchWorkItem) -> Void
    private var auto: Bool { defaults.object(forKey: key+".auto") as? Bool ?? true }
    private var paused: Bool { defaults.bool(forKey:key+".paused") }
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
    static func valid(_ name: String) -> Bool {
        name.range(of: #"^(?:P06C|SYNC NINJA GLOW)(?:[_ -][A-Za-z0-9-]{1,18})?$"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    init(defaults: UserDefaults = .standard,
         permitted: @escaping () -> Bool = { CBManager.authorization == .allowedAlways },
         later: @escaping (Double, DispatchWorkItem) -> Void = { delay, item in
             DispatchQueue.main.asyncAfter(deadline:.now()+delay,execute:item)
         },
         makeLink: @escaping (String, UUID) -> GlowTransport = { LampLink(name: $0, identifier: $1) },
         publish: @escaping ([String: Any]) -> Void) {
        self.makeLink = makeLink
        self.permitted = permitted
        self.later = later
        self.publish = publish
        self.defaults = defaults
        super.init()
    }

    private func report() {
        var info: [String: Any] = ["phase":phase, "active":active, "error":failure,
            "session":session, "waiting":waiting, "name":"SYNC NINJA GLOW",
            "automatic":auto, "retrying":retry != nil || autoInFlight,
            "recent":recent != nil, "choices": choices.enumerated().map { index, choice in
                let named = !["SYNC NINJA GLOW","P06C"].contains(choice.name.uppercased())
                let suffix = named ? String(choice.name.suffix(4)) : String(index+1)
                return ["token":choice.token, "name":suffix]
            }]
        if let state, phase == "ready" {
            info["on"] = state.on
            info["music"] = state.music
            info["brightness"] = state.brightness
            if let value = state.sensitivity { info["micGain"] = min(100,value+1) }
        }
        publish(info)
    }
    func handle(_ data: [String: Any]) {
        guard let op = data["op"] as? String else { return }
        if op == "status" { report(); return }
        guard (data["session"] as? Int) == session else { return }
        switch op {
        case "automatic":
            guard let enabled = data["enabled"] as? Bool else { return }
            defaults.set(enabled, forKey:key+".auto")
            if enabled {
                defaults.set(false, forKey:key+".paused")
                report()
                resume()
            } else if autoInFlight || retry != nil { disconnect() }
            else { report() }
        case "scan":
            guard link == nil, manager == nil else { return }
            scan()
        case "connect":
            guard link == nil else { return }
            if let token = data["choice"] as? String {
                guard let choice = choices.first(where: { $0.token == token }) else { return }
                select(choice)
            } else if let recent { select(recent) }
        case "disconnect":
            // Releasing to the phone or the standalone app must survive a
            // sleep/wake, controller reload or app restart.
            defaults.set(true, forKey:key+".paused")
            disconnect()
        case "start", "frame":
            guard let link, phase == "ready", let kind = data["kind"] as? String,
                  ["follow","solid","paint","music"].contains(kind),
                  let scene = GlowTarget.parse(data),
                  (kind == "music") == (scene.mode == .music),
                  scene.mode != .off || kind == "follow" else { return }
            if op == "start" {
                if active != kind || kind == "music" { link.replace() }
                active = kind
                waiting = true
                report()
            } else if active != kind { return }
            else if kind == "music" && !waiting {
                waiting = true
                report()
            }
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
        retry?.cancel()
        retry = nil
        autoInFlight = false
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

    // An automatic connection may only use a previously selected device.
    // There is no scan of alternatives and no saved output is ever resumed.
    func resume() {
        guard link == nil, manager == nil, retry == nil, choices.isEmpty,
              auto, !paused, let recent, permitted() else { return }
        attempts = 0
        select(recent, automatic: true)
    }
    private func lost(_ why: String, reconnect: Bool) {
        disconnect(why, notify: false)
        if reconnect && auto && !paused, let choice = recent, permitted(), attempts < 4 {
            let stamp = session
            let work = DispatchWorkItem { [weak self] in
                guard let self, stamp == self.session, self.link == nil, self.manager == nil,
                      self.retry != nil, self.auto, !self.paused else { return }
                self.retry = nil
                guard self.permitted() else { self.report(); return }
                self.select(choice, automatic: true)
            }
            retry = work
            later([1.0,3.0,8.0,18.0][attempts],work)
            attempts += 1
        }
        report()
    }
    private func select(_ choice: Choice, automatic: Bool = false) {
        disconnect(notify: false)
        autoInFlight = automatic
        if !automatic { attempts = 0 }
        let lamp = makeLink(choice.name, choice.identifier)
        link = lamp
        lamp.snapshot = { [weak self, weak lamp] snapshot in
            guard let self, let lamp, self.link === lamp else { return }
            self.state = snapshot
        }
        lamp.changed = { [weak self, weak lamp] value in
            guard let self, let lamp, self.link === lamp else { return }
            switch value {
            case .ready:
                self.phase = "ready"
                self.autoInFlight = false
                self.attempts = 0
                self.defaults.set(false, forKey:self.key+".paused")
                self.defaults.set(["uuid":choice.identifier.uuidString, "name":choice.name], forKey:self.key)
            case .connecting: self.phase = "connecting"
            case .idle: self.disconnect(); return
            case .failure(let why):
                let recoverable = !["控制接口不匹配","找不到灯光服务","灯体未确认拾音模式，请重新连接","灯体未确认拾音增益，请重试",
                    "请在系统设置的「隐私与安全性 → 蓝牙」允许访问"].contains(why)
                self.lost(why, reconnect: recoverable && (self.phase == "ready" || self.autoInFlight))
                return
            }
            self.report()
        }
        lamp.delivered = { [weak self, weak lamp] target in
            guard let self, let lamp, self.link === lamp else { return }
            let on = target.mode != .off
            let music = target.mode == .music
            let gain = on ? target.brightness : self.state?.brightness ?? 30
            let changed = self.waiting || self.state?.on != on || self.state?.music != music || self.state?.brightness != gain
            self.waiting = false
            self.state = LightState(on: on, rgb: target.pixels.first ?? self.state?.rgb ?? .honey,
                                    brightness: gain, music: music, sensitivity:target.sensitivity ?? self.state?.sensitivity)
            if changed { self.report() }
        }
        lamp.connect()
    }
}
