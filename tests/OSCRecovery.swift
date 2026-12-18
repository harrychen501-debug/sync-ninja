// Build in the repository root with src/OSC.swift and src/DjayLink.swift only.
// Never launches the app, opens a window or binds the performance port.
import Foundation
import Darwin

typealias Batch = [[Any]]
let a = "/djay/turntable1/", b = "/djay/turntable2/"
let title = "song/title", time = "playback/time", meter = "/djay/mixer/turntable1/meter"
let load = "song/loaded", playing = "playback/playing"
let first: Batch = [[a+title, "第一首"], [a+"song/artist", "A"], [a+"song/duration", 240], [a+load, 1],
                    [a+playing, true], [a+time, 23.0], [meter, -3], [b+title, "Other"], [b+time, 7.5]]
func value(_ path: String, _ batch: Batch) -> Any? { batch.last { $0[0] as? String == path }?[1] }
func wait(_ seconds: Double) { RunLoop.main.run(until: Date(timeIntervalSinceNow: seconds)) }
func check(_ ok: @autoclosure () -> Bool, line: UInt = #line) {
    if !ok() { fatalError("continuity failure at line \(line)") }
}

func snapshots() {
    var fresh = DjaySnapshot()
    fresh.record(first, at: 100)
    check(fresh.rows(at: 100.1).count == first.count)
    check(fresh.rows(at: 103).isEmpty)
    check(fresh.rows(at: 99.9).isEmpty)
    fresh.record([[meter, -7]], at: 105)
    check(value(a+title, fresh.rows(at: 105)) == nil)
    for (seconds, shouldRecover) in [(23.1, true), (28.2, true), (88.0, false), (0.0, false)] {
        var snap = fresh
        snap.record([[a+time, seconds]], at: 105)
        snap.record([[a+time, seconds+0.1]], at: 105.1)
        let replay = snap.rows(at: 105.2)
        check((value(a+title, replay) != nil) == shouldRecover)
        check(value(b+title, replay) == nil)
        snap.record([[a+title, "Retitled"]], at: 105.3)
        check(value(a+title, snap.rows(at: 105.4)) as? String == "Retitled")
        check(value(a+"song/artist", snap.rows(at: 105.4)) == nil)
    }
    var loop = fresh
    loop.record([[a+"loop/inTime", 21], [a+"loop/outTime", 24], [a+"loop/active", 1], [a+time, 21.5]], at: 105.5)
    check(value(a+title, loop.rows(at: 105.6)) != nil)
    loop.record([[a+time, 21.5]], at: 201)
    check(value(a+title, loop.rows(at: 201)) == nil)

    var changed = DjaySnapshot()
    changed.record(first, at: 105)
    changed.record([[a+"song/artist", "B"], [a+title, "Second"], [a+time, 10]], at: 105.2)
    check(value(a+"song/artist", changed.rows(at: 105.3)) as? String == "B")
    check(value(a+"song/duration", changed.rows(at: 105.3)) == nil)
    changed.record([[a+load, false]], at: 105.4)
    let empty = changed.rows(at: 105.5)
    check(value(a+title, empty) == nil && value(a+time, empty) == nil)
    check(value(b+title, empty) as? String == "Other")
    changed.record([[a+load, 1], [a+time, 0]], at: 105.6)
    check(value(a+title, changed.rows(at: 105.7)) == nil)
    let validCount = changed.rows(at: 105.7).count
    for n in 0..<5000 { changed.record([[a+"unknown/\(n)", n]], at: 105.8) }
    check(changed.rows(at: 105.8).count == validCount)
    check(changed.rows(at: 109).isEmpty)
    print("PASS fresh replay, independent deck expiry, meter-only recovery, loop and gap validation, unload, bounded OSC paths")
}

final class Fake: DjayReceiver {
    var starts = [Date]()
    var stops = 0
    var data: ((Batch) -> Void)?
    var fail: ((String) -> Void)?
    var reject = false
    func start(port: UInt16, onBatch: @escaping (Batch) -> Void, onError: @escaping (String) -> Void) {
        check(port > 50000 && Thread.isMainThread)
        starts.append(Date())
        data = onBatch
        fail = onError
        if reject { onError("bind") }
    }
    func stop() { stops += 1; data = nil; fail = nil }
}
let port: UInt16 = .random(in: 51500...64000)
func webKit() {
    let fake = Fake()
    var deliveries = [Batch](), completions = [() -> Void]()
    let link = DjayLink(port: port, receiver: fake, status: { check($0 == nil) }) { batch, done in
        check(JSONSerialization.isValidJSONObject(batch))
        deliveries.append(batch)
        completions.append(done)
    }
    link.start()
    fake.data?(first)
    fake.data?([[a+time, 24]])
    check(deliveries.isEmpty)
    link.ready()
    check(deliveries.count == 1)
    check(value(a+title, deliveries[0]) as? String == "第一首" && value(a+time, deliveries[0]) as? Int == 24)
    for i in 0..<1500 { fake.data?([[meter, i], [a+time, i]]) }
    fake.data?([[a+load, 0]])
    fake.data?([[a+title, "New"], [a+load, 1]])
    for i in 0..<600 { fake.data?([[a+time, i]]) }
    check(deliveries.count == 1)
    completions[0]()
    check(deliveries.count == 2 && deliveries[1].count < 9)
    check(deliveries[1].filter { $0[0] as? String == a+load }.map { $0[1] as? Int } == [0,1])
    check(value(a+time, deliveries[1]) as? Int == 599)
    check(value(a+title, deliveries[1]) as? String == "New")

    link.detach()
    fake.data?([[a+title,"While down"],[a+time,4],[b+load,0]])
    check(deliveries.count == 2)
    link.ready()
    check(deliveries.count == 3 && value(a+title, deliveries[2]) as? String == "While down")
    check(value(b+title, deliveries[2]) == nil)
    fake.data?([[a+time,5],[a+time,6]])
    completions[1]() // An obsolete WebKit callback cannot advance the new page.
    check(deliveries.count == 3)
    completions[2]()
    check(deliveries.count == 4 && deliveries[3].map { $0[1] as? Int } == [5,6])
    completions[3]()
    link.restart()
    link.start()
    check(fake.starts.count == 1 && fake.stops == 0)
    link.restart()
    fake.data?([[meter, -10]])
    fake.data?([[meter, -11]])
    completions[4]()
    check(deliveries.count == 6 && value(a+title, deliveries[5]) as? String == "While down")
    check(value(meter, deliveries[5]) as? Int == -11)
    link.stop()
    check(fake.stops == 1)
    print("PASS launch before ready, 2,102 delayed frames collapsed, unload retained, page failure/recovery, old callback ignored, healthy restart")
}

func realConflict() {
    let owner = OSCReceiver()
    let fail: (String) -> Void = { fatalError($0) }
    owner.start(port: port, onBatch: { _ in }, onError: fail)
    var states = [String?](), result = [Batch]()
    let link = DjayLink(port: port, status: { states.append($0) }) { rows, complete in
        result.append(rows)
        complete()
    }
    link.start()
    check(states.isEmpty)
    link.ready()
    check(states.count == 1 && states[0]?.contains("in use") == true)
    owner.stop()
    wait(1.25)
    check(states.count == 2 && states[1] == nil)

    let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
    check(fd >= 0)
    defer { Darwin.close(fd) }
    var addr = sockaddr_in()
    addr.sin_family = sa_family_t(AF_INET)
    addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    addr.sin_addr = in_addr(s_addr: INADDR_LOOPBACK.bigEndian)
    addr.sin_port = port.bigEndian
    func padded(_ s: String) -> [UInt8] {
        var bytes = Array(s.utf8) + [0]
        while bytes.count % 4 != 0 { bytes.append(0) }
        return bytes
    }
    func song(_ s: String) {
        let bytes = padded(a+title) + padded(",s") + padded(s)
        let sent = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                sendto(fd, bytes, bytes.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        check(sent == bytes.count)
        wait(0.09)
    }
    song("One")
    check(result.count == 1 && value(a+title, result[0]) as? String == "One")
    link.detach()
    song("Two")
    check(result.count == 1)
    link.ready()
    check(result.count == 2 && value(a+title, result[1]) as? String == "Two")
    link.stop()
    owner.start(port: port, onBatch: { _ in }, onError: fail)
    owner.stop()
    print("PASS real bind conflict, automatic recovery, background pickup and immediate port reuse on 127.0.0.1:\(port)")
}

func silentReload() {
    let source = Fake()
    var batches = [Batch]()
    let link = DjayLink(port: port, receiver: source, status: { check($0 == nil) }) { rows, done in
        batches.append(rows)
        done()
    }
    link.start()
    source.data?(first)
    wait(DjaySnapshot.freshness + 0.15)
    link.ready()
    check(batches.isEmpty)
    source.data?([[meter, -23], [b+time, 190]])
    check(batches.count == 1 && value(a+title, batches[0]) == nil && value(b+title, batches[0]) == nil)
    source.data?([[a+time, 23.0]])
    check(batches.count == 2 && value(a+title, batches[1]) as? String == "第一首")
    check(value(b+title, batches[1]) == nil)
    source.data?([[b+title, "Actually new"]])
    check(batches.count == 3 && value(b+title, batches[2]) as? String == "Actually new")
    link.stop()
    print("PASS page ready after silence, first plausible position restores identity without sending a stale second deck")
}

let fake = Fake()
var states = [String?]()
let link = DjayLink(port: port, receiver: fake, status: { states.append($0) }, deliver: { _, done in done() })
link.start()
link.ready()
fake.reject = true
fake.fail?("read")
snapshots()
webKit()
realConflict()
silentReload()
while fake.starts.count < 6 && Date().timeIntervalSince(fake.starts[0]) < 26 { wait(0.1) }
check(fake.starts.count == 6)
let intervals = (1...5).map { fake.starts[$0].timeIntervalSince(fake.starts[$0-1]) }
for (actual, target) in zip(intervals, [1.0, 2, 4, 8, 8]) { check(actual > target-0.05 && actual < target+1.5) }
check(states.count == 2 && states[0] == nil && states[1] == "read")
fake.reject = false
link.restart()
check(fake.starts.count == 7 && states.count == 3 && states[2] == nil)
fake.data?(first)
fake.fail?("read")
wait(1.25)
check(fake.starts.count == 8 && states.count == 5 && states[4] == nil)
fake.fail?("read")
link.stop()
wait(1.25)
check(fake.starts.count == 8)
print("PASS read interruption, real 1/2/4/8/8s backoff, error deduplication, manual retry, traffic resets delay, teardown cancels retry")
