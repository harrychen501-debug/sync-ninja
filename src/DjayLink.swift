import Foundation

// This cache lives for one launch only. Only the addresses the controller
// consumes can occupy a slot, with one scalar per address, across four decks.
struct DjaySnapshot {
    private struct Sample {
        let path: String
        let value: Any
        let order: Int
        let at: TimeInterval
        var number: Double? { (value as? NSNumber)?.doubleValue ?? Double(value as? String ?? "") }
    }
    private static let paths: [String: Int] = {
        var fields = ["song/title", "song/artist", "song/album", "song/genre", "song/duration", "song/bpm", "song/loaded",
                      "playback/playing", "playback/bpm", "playback/time", "playback/beat", "playback/bar", "playback/phase",
                      "loop/inTime", "loop/outTime", "loop/beats", "loop/active"]
        for stem in ["vocals", "harmonic", "drums", "bass"] {
            fields += ["mute", "solo", "level", "audibleVolume"].map { "neuralmix/\(stem)/" + $0 }
        }
        for slot in 1...3 {
            fields += ["active", "type", "dryWet", "parameterIsStepped", "parameterSteppedValue"].map { "fx/\(slot)/" + $0 }
        }
        var paths = ["/djay/mixer/crossfader": 0]
        for deck in 1...4 {
            for field in fields { paths["/djay/turntable\(deck)/" + field] = deck }
            for field in ["eq/low", "eq/high", "filter/position", "lineFader", "externalLineFader", "meter"] {
                paths["/djay/mixer/turntable\(deck)/" + field] = 0
            }
        }
        return paths
    }()
    private var values = [String: Sample]()
    private var unconfirmed = Set<Int>()
    private var unloads = [Int: Sample]()
    private(set) var order = 0
    private var last: TimeInterval?
    static let freshness: TimeInterval = 3

    // A controller may come back while OSC is still silent. Hold these
    // identities until their own transport or title is confirmed again.
    func hiddenTitles(at now: TimeInterval) -> Set<Int> {
        var hidden = unconfirmed
        for deck in 1...4 {
            let prefix = "/djay/turntable\(deck)/"
            guard let title = values[prefix + "song/title"] else { continue }
            let last = max(title.at, values[prefix + "playback/time"]?.at ?? title.at)
            if now < last || now - last >= Self.freshness { hidden.insert(deck) }
        }
        return hidden
    }

    // Use the same continuity test as live.js. A resumed meter alone cannot
    // validate a track and a seek during a disconnect could be a new song.
    private func continues(_ prefix: String, _ next: Sample) -> Bool {
        func number(_ field: String) -> Double { values[prefix + field]?.number ?? 0 }
        guard let prev = values[prefix + "playback/time"], let t = prev.number, let seconds = next.number else { return false }
        let gap = next.at - prev.at, delta = seconds - t
        let base = number("song/bpm"), bpm = number("playback/bpm"), duration = number("song/duration")
        let rate = base > 0 && bpm > 0 ? bpm / base : 1
        let a = number("loop/inTime"), b = number("loop/outTime")
        let loop = number("loop/active") != 0 && values[prefix + "loop/inTime"] != nil && b > a && seconds >= a - 0.1 && seconds <= b + 0.1
        return gap >= 0 && gap < 90 && (duration <= 0 || seconds < duration + 0.5) &&
            (abs(delta) < 0.6 || abs(delta - gap * rate) < 0.65 + gap * 0.12 || loop)
    }

    mutating func record(_ batch: [[Any]], at now: TimeInterval) {
        let start = order
        for row in batch {
            guard row.count > 1, let path = row[0] as? String, let deck = Self.paths[path] else { continue }
            let value: Any = (row[1] as? String).map { String($0.prefix(512)) } ?? row[1]
            order += 1
            last = now
            let sample = Sample(path: path, value: value, order: order, at: now)
            if deck != 0 {
                let prefix = "/djay/turntable\(deck)/"
                let title = values[prefix + "song/title"]
                let unloaded = path.hasSuffix("/song/loaded") && sample.number == 0
                let named = path.hasSuffix("/song/title")
                let replaced = named && title != nil && title?.value as? String != value as? String
                if unloaded || replaced {
                    // Allow artist, duration etc. to precede a replacement
                    // title in its bundle. A real unload clears everything.
                    values = values.filter { Self.paths[$0.key] != deck || (!unloaded && $0.value.order > start) }
                    if unloaded {
                        unloads[deck] = sample
                        values["/djay/mixer/turntable\(deck)/meter"] = nil
                    }
                }
                if named || unloaded { unconfirmed.remove(deck) }
                if path.hasSuffix("/playback/time"), let title,
                   now - max(title.at, values[path]?.at ?? title.at) >= Self.freshness, !continues(prefix, sample) {
                    unconfirmed.insert(deck)
                }
            }
            values[path] = sample
        }
    }

    func rows(at now: TimeInterval, after cursor: Int? = nil) -> [[Any]] {
        guard let last, now >= last, now - last < Self.freshness else { return [] }
        let withheld = hiddenTitles(at: now)
        var rows = [Sample]()
        for (path, sample) in values {
            if let cursor, sample.order <= cursor { continue }
            let age = now - sample.at
            if age >= 0.5 && (path.hasSuffix("/meter") || path.hasSuffix("/phase")) { continue }
            if let deck = Self.paths[path], deck != 0 {
                let prefix = "/djay/turntable\(deck)/"
                let position = values[prefix + "playback/time"]?.at
                if path.hasPrefix(prefix + "song/"), !path.hasSuffix("/loaded"), withheld.contains(deck) { continue }
                if path.hasPrefix(prefix + "playback/") && age >= Self.freshness &&
                    (path.hasSuffix("/time") || now - (position ?? -.infinity) >= Self.freshness) { continue }
            }
            rows.append(sample)
        }
        // During a blocked JS call preserve an explicit unload even if a new
        // load overtook it. A fresh page has no prior deck to clear.
        if let cursor {
            for sample in unloads.values where sample.order > cursor && values[sample.path]?.order != sample.order {
                rows.append(sample)
            }
        }
        return rows.sorted { $0.order < $1.order }.map { [$0.path, $0.value] }
    }
}

protocol DjayReceiver: AnyObject {
    func start(port: UInt16, onBatch: @escaping ([[Any]]) -> Void, onError: @escaping (String) -> Void)
    func stop()
}
extension OSCReceiver: DjayReceiver {}

// Main-queue lifecycle. The UDP socket belongs to the app, not to WebKit.
final class DjayLink {
    private let port: UInt16
    private let receiver: DjayReceiver
    private let status: (String?) -> Void
    private let deliver: ([[Any]], @escaping () -> Void) -> Void
    private var bound = false
    private var retry: DispatchWorkItem?
    private var delay = 1
    private var error: String?
    private var snapshot = DjaySnapshot()
    private var deferred = Set<Int>()
    private var attached = false
    private var generation = 0
    private var sending = false
    private var replayQueued = false
    private var waiting: [[Any]]?
    private var waitingAt: TimeInterval = 0

    init(port: UInt16, receiver: DjayReceiver = OSCReceiver(), status: @escaping (String?) -> Void,
         deliver: @escaping ([[Any]], @escaping () -> Void) -> Void) {
        self.port = port
        self.receiver = receiver
        self.status = status
        self.deliver = deliver
    }

    func start() {
        guard !bound, retry == nil else { return }
        bound = true // Bind errors are synchronous, read errors are asynchronous.
        receiver.start(port: port, onBatch: { [weak self] rows in
            guard let self, self.bound else { return }
            self.delay = 1
            let now = Date.timeIntervalSinceReferenceDate
            self.snapshot.record(rows, at: now)
            guard self.attached else { return }
            if !self.deferred.isEmpty && !self.deferred.isSubset(of: self.snapshot.hiddenTitles(at: now)) {
                self.replay(at: now)
            } else { self.send(rows) }
        }, onError: { [weak self] reason in self?.failed(reason) })
        if bound {
            error = nil
            if attached { status(nil) }
        }
    }

    private func failed(_ reason: String) {
        guard bound else { return }
        bound = false
        waiting = nil
        replayQueued = false
        receiver.stop()
        if attached && error == nil { status(reason) }
        error = reason
        let work = DispatchWorkItem { [weak self] in
            self?.retry = nil
            self?.start()
        }
        retry = work
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(delay), execute: work)
        delay = min(delay * 2, 8)
    }

    func ready() {
        attached = true
        status(error)
        if bound { replay(at: Date.timeIntervalSinceReferenceDate) }
        else { deferred = Set(1...4) }
    }

    private func replay(at now: TimeInterval) {
        // A requested restore must not be reduced to just the latest meter
        // delta if the previous call is still waiting for WebKit.
        if sending { replayQueued = true; waiting = []; return }
        deferred = snapshot.hiddenTitles(at: now)
        send(snapshot.rows(at: now))
    }

    func restart() {
        if bound { ready(); return }
        retry?.cancel()
        retry = nil
        error = nil
        delay = 1
        start()
    }

    func detach() {
        attached = false
        generation &+= 1
        sending = false
        replayQueued = false
        waiting = nil
    }

    func stop() {
        detach()
        bound = false
        retry?.cancel()
        retry = nil
        receiver.stop()
        snapshot = DjaySnapshot()
    }

    // Keep one call in flight. Preserve the next ordinary frame verbatim,
    // collapsing longer stalls to only the state changed since that call.
    private func send(_ rows: [[Any]]) {
        guard attached, !rows.isEmpty else { return }
        if sending {
            waiting = waiting == nil ? rows : []
            waitingAt = Date.timeIntervalSinceReferenceDate
            return
        }
        sending = true
        let page = generation, cursor = snapshot.order
        deliver(rows) { [weak self] in
            guard let self, self.generation == page else { return }
            self.sending = false
            guard let pending = self.waiting else { return }
            self.waiting = nil
            let now = Date.timeIntervalSinceReferenceDate
            if self.replayQueued || now - self.waitingAt >= DjaySnapshot.freshness {
                self.replayQueued = false
                self.replay(at: now)
            } else {
                self.send(pending.isEmpty ? self.snapshot.rows(at: now, after: cursor) : pending)
            }
        }
    }
}
