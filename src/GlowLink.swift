import CoreBluetooth
import Foundation

enum GlowPhase: Equatable { case idle, connecting, ready, failure(String) }

protocol GlowTransport: AnyObject {
    var name: String { get }
    var changed: ((GlowPhase) -> Void)? { get set }
    var delivered: ((GlowTarget) -> Void)? { get set }
    var snapshot: ((LightState) -> Void)? { get set }
    func connect()
    func disconnect()
    func freeze()
    func replace()
    func set(_ target: GlowTarget)
}

// All CoreBluetooth delegates and requests run on the main queue. There is one
// confirmed target, at most one outstanding write and one replaceable destination.
final class LampLink: NSObject, GlowTransport, CBCentralManagerDelegate, CBPeripheralDelegate {
    private(set) var phase = GlowPhase.idle { didSet { changed?(phase) } }
    var changed: ((GlowPhase) -> Void)?
    var delivered: ((GlowTarget) -> Void)?
    var snapshot: ((LightState) -> Void)?
    private var reading = false
    private var readAccepted = false
    private var report: LightState?
    private var fresh: LightState?
    private var verification: GlowTarget?
    private var attempts = 0

    let name: String
    let identifier: UUID
    private var central: CBCentralManager?
    private var device: CBPeripheral?
    private var write: CBCharacteristic?
    private var outbox = GlowOutbox()
    private var sentCode: UInt8 = 0
    private var timeout, step: DispatchWorkItem?
    private var session: UInt64 = 0

    init(name: String, identifier: UUID) {
        self.name = name
        self.identifier = identifier
        super.init()
    }
    private func delay(_ seconds: Double, _ action: @escaping (LampLink) -> Void) -> DispatchWorkItem {
        let token = session
        let task = DispatchWorkItem { [weak self] in
            if let self, self.session == token { action(self) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: task)
        return task
    }
    func disconnect() { reset(.idle) }
    private func reset(_ result: GlowPhase) {
        session &+= 1
        timeout?.cancel(); step?.cancel()
        timeout = nil; step = nil
        if central?.isScanning == true { central?.stopScan() }
        device?.delegate = nil
        if let device, central?.state == .poweredOn { central?.cancelPeripheralConnection(device) }
        central?.delegate = nil
        device = nil; write = nil; central = nil
        reading = false; readAccepted = false; report = nil
        fresh = nil; verification = nil; attempts = 0
        outbox = GlowOutbox()
        phase = result
    }
    func connect() {
        guard central == nil else { return }
        session &+= 1
        phase = .connecting
        central = CBCentralManager(delegate: self, queue: .main)
        timeout = delay(50) { $0.reset(.failure("未取得蓝牙权限，请检查系统设置")) }
    }
    // A delayed frame cannot connect a device or re-arm a disconnected link.
    func set(_ state: GlowTarget) {
        guard phase == .ready else { return }
        if state.mode != .music { verification = nil; attempts = 0 }
        if state == outbox.last && outbox.batch == nil && !outbox.writing && verification == nil && !reading {
            outbox.cancel()
            delivered?(state)
            return
        }
        outbox.offer(state)
        if step == nil && !outbox.writing && !reading { pump() }
    }
    func freeze() { outbox.freeze() }
    func replace() {
        verification = nil
        attempts = 0
        outbox.cancel(forget: outbox.last?.mode == .music)
    }
    private func pump() {
        step = nil
        guard phase == .ready, !reading else { return }
        if verification != nil { readStatus(); return }
        let goal = outbox.target
        guard let packet = outbox.next(initiallyOn: report?.on) else {
            if let goal, !outbox.writing && goal == outbox.last { delivered?(goal) }
            return
        }
        guard let device, let write, device.state == .connected else {
            reset(.failure("蓝牙连接中断，请重试")); return
        }
        timeout?.cancel()
        timeout = delay(3) { $0.reset(.failure("灯没有响应，请重试")) }
        sentCode = packet[1]
        if sentCode == 0x11 { report?.on = packet[3] == 1 }
        device.writeValue(packet, for: write, type: .withResponse)
    }
    func centralManagerDidUpdateState(_ manager: CBCentralManager) {
        guard manager === central else { return }
        switch manager.state {
        case .poweredOn:
            guard phase == .connecting, device == nil else { return }
            timeout?.cancel()
            timeout = delay(25) { $0.reset(.failure("请确认 GLOW 已通电，并断开其他控制端")) }
            if let lamp = manager.retrievePeripherals(withIdentifiers:[identifier]).first {
                device = lamp
                lamp.delegate = self
                manager.connect(lamp)
            } else {
                manager.scanForPeripherals(withServices: [CBUUID(string:"C06C")])
            }
        case .poweredOff: reset(.failure("请先打开 Mac 蓝牙"))
        case .unauthorized: reset(.failure("请在系统设置的「隐私与安全性 → 蓝牙」允许访问"))
        case .unsupported: reset(.failure("这台 Mac 不支持低功耗蓝牙"))
        case .resetting: reset(.failure("蓝牙正在重启，请稍后重试"))
        default: break
        }
    }
    func centralManager(_ manager: CBCentralManager, didDiscover lamp: CBPeripheral,
                        advertisementData ad: [String:Any], rssi: NSNumber) {
        guard manager === central, device == nil, lamp.identifier == identifier else { return }
        manager.stopScan()
        device = lamp
        lamp.delegate = self
        manager.connect(lamp)
    }
    func centralManager(_ manager: CBCentralManager, didConnect lamp: CBPeripheral) {
        guard manager === central, lamp === device else { return }
        lamp.discoverServices([CBUUID(string:"E06C")])
    }
    func centralManager(_ manager: CBCentralManager, didFailToConnect lamp: CBPeripheral, error: Error?) {
        if manager === central && lamp === device { reset(.failure("连接失败，请先退出手机端 App")) }
    }
    func centralManager(_ manager: CBCentralManager, didDisconnectPeripheral lamp: CBPeripheral, error: Error?) {
        if manager === central && lamp === device { reset(.failure("连接已中断，请重新连接")) }
    }
    func peripheral(_ lamp: CBPeripheral, didDiscoverServices error: Error?) {
        guard lamp === device else { return }
        guard error == nil, let s = lamp.services?.first(where: { $0.uuid.uuidString == "E06C" })
        else { reset(.failure("找不到灯光服务")); return }
        lamp.discoverCharacteristics([CBUUID(string:"A06C"), CBUUID(string:"F06C")], for:s)
    }
    func peripheral(_ lamp: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard lamp === device else { return }
        guard error == nil, let tx = service.characteristics?.first(where: { $0.uuid.uuidString == "A06C" }),
              tx.properties.contains(.write), lamp.maximumWriteValueLength(for:.withResponse) >= 28,
              let rx = service.characteristics?.first(where: { $0.uuid.uuidString == "F06C" }),
              rx.properties.contains(.notify) else { reset(.failure("控制接口不匹配")); return }
        write = tx
        lamp.setNotifyValue(true, for:rx)
    }
    func peripheral(_ lamp: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
        guard lamp === device, c.uuid.uuidString == "F06C" else { return }
        guard error == nil, c.isNotifying else { reset(.failure("无法接收灯的反馈")); return }
        timeout?.cancel()
        step = delay(0.3) { $0.readStatus() }
    }
    private func readStatus() {
        guard let device, let write, device.state == .connected else {
            reset(.failure("蓝牙连接中断，请重试")); return
        }
        step = nil
        reading = true
        readAccepted = false
        fresh = nil
        timeout?.cancel()
        timeout = delay(4) { $0.reset(.failure("读取失败，请重试")) }
        device.writeValue(P06C.status, for: write, type: .withResponse)
    }
    private func finishReading() {
        // Reading requires BOTH the ATT acknowledgement and a new 107-byte
        // status, in either order. A cached response cannot verify sound.
        guard reading, readAccepted, let value = fresh else { return }
        reading = false
        fresh = nil
        report = value
        timeout?.cancel()
        if phase == .connecting {
            step = delay(0.1) { $0.pump() }
            snapshot?(value)
            phase = .ready
            return
        }
        if let goal = verification {
            verification = nil
            if goal.confirmed(by: value) {
                attempts = 0
                snapshot?(value)
                if outbox.target == nil || outbox.target == goal { delivered?(goal) }
            } else if attempts == 0 {
                attempts = 1
                let retry = outbox.target ?? goal
                outbox.cancel(forget: true)
                outbox.offer(retry)
                step = delay(0.14) { $0.pump() }
                return
            } else {
                reset(.failure(value.music ? "灯体未确认拾音增益，请重试":"灯体未确认拾音模式，请重新连接")); return
            }
        }
        pump()
    }
    func peripheral(_ lamp: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
        guard lamp === device, c.uuid.uuidString == "F06C", reading, error == nil,
              let bytes = c.value, let state = P06C.decode(bytes) else { return }
        fresh = state
        finishReading()
    }
    func peripheral(_ lamp: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
        guard lamp === device, c === write else { return }
        guard error == nil else { reset(.failure("灯光指令发送失败")); return }
        if reading { readAccepted = true; finishReading(); return }
        guard outbox.writing else { return }
        timeout?.cancel()
        let finished = outbox.acknowledged()
        // The strip only supports writes with response. Its acknowledgement
        // clocks continuous zone writes directly. Configuration needs the
        // longer command spacing of the verified standalone controller.
        if let finished, finished.mode == .music {
            verification = finished
            step = delay(0.34) { $0.pump() }
            return
        }
        let pause = sentCode == 0x04 ? 0.0 : 0.135
        if pause == 0 {
            step = nil
            pump()
        } else {
            step = delay(pause) { $0.pump() }
        }
        if let finished { delivered?(finished) }
    }
}
