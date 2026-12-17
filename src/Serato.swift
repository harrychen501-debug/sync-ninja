import AppKit

/// Read metadata only for a selected source. Pass a deck identity to the
/// WebView, never Serato's filesystem paths. Only the native side resolves them.
final class SeratoSource {
    private let history = SeratoHistory()
    private let clock = SeratoClock()
    private let stream = SeratoDeckStream()
    private var remote: SeratoRemote?
    private var paired = false
    private var running = false
    private let suppliedID: String?
    private let query = DispatchQueue(label: "syncninja.serato.metadata", qos: .utility)
    private var timer: DispatchSourceTimer?
    private var revision = 0
    private var entries = [[String: Any]]()
    private var emptyCount = 0
    private var notify: ((String,[String:Any])->Void)?

    init(deviceID: String? = nil) {
        suppliedID = deviceID
    }

    func start(_ send: @escaping (String,[String:Any])->Void) {
        stop()
        notify = send
        let token = revision
        let poll = DispatchSource.makeTimerSource(queue: query)
        poll.schedule(deadline: .now(), repeating: .milliseconds(620), leeway: .milliseconds(40))
        poll.setEventHandler { [weak self] in
            guard let self else {return}
            let running = NSRunningApplication.runningApplications(withBundleIdentifier: "com.serato.seratodj").contains { !$0.isTerminated }
            let result = running ? self.history.snapshot() : []
            DispatchQueue.main.async {
                guard token == self.revision else {return}
                // A SQLite writer may briefly make the snapshot unavailable.
                self.emptyCount = result.isEmpty ? self.emptyCount + 1 : 0
                if running && !self.entries.isEmpty && self.emptyCount == 1 {return}
                self.entries = result
                self.running = running
                self.publishHistory()
            }
        }
        timer = poll
        poll.resume()
        let client = SeratoRemote(deviceID:suppliedID)
        let id = client.deviceID
        remote = client
        stream.onSnapshot = { [weak self] tracks in
            guard let self, token == self.revision, self.paired else { return }
            self.notify?("seratoRemote",["state":"paired","deviceID":id,"tracks":tracks,
                                          "mixer":self.stream.mixer])
        }
        client.start { [weak self] event,args in
            guard let self, token == self.revision else { return }
            switch event {
            case "paired":
                // Wait for an actual deck status before taking over the UI.
                return
            case "/Status/Video/Deck/Mixer/Upfader", "/Status/Video/Mixer/Crossfader":
                self.stream.receiveMixer(event,args,paired:self.paired)
            case "offline", "failed", "available", "ready":
                let previous = self.paired
                if previous {
                    guard event == "offline" || event == "failed" else { return }
                    self.paired = false
                }
                if event == "offline" || event == "failed" { self.stream.reset() }
                self.notify?("seratoRemote",["state":event,"deviceID":id,"tracks":[]])
                if previous { self.publishHistory() }
            default:
                if self.stream.receive(event,args) && !self.paired {
                    self.paired = true
                    self.clock.stop()
                    self.stream.initialSnapshot()
                }
            }
        }
    }

    private func publishHistory() {
        // Keep history warm for a disconnect. Do not disturb a Remote snapshot
        // when Serato writes the corresponding history entry a few seconds later.
        guard !paired else { return }
        notify?("serato", ["running":running, "tracks":entries.map { row in
            row.filter { $0.key != "path" && $0.key != "played" }
        }])
    }
    func readClock(_ enabled: Bool) {
        guard enabled, timer != nil, !paired else {clock.stop();return}
        let token = revision
        clock.start { [weak self] data in
            guard let self, token == self.revision, !self.paired else { return }
            self.notify?("seratoTime",data)
        }
    }
    func stop() {
        revision &+= 1
        timer?.cancel()
        timer = nil
        remote?.stop()
        remote = nil
        paired = false
        stream.onSnapshot = nil
        stream.reset()
        running = false
        clock.stop()
        entries.removeAll()
        emptyCount = 0
        notify = nil
    }
    func original(_ data: [String: Any]) -> URL? {
        if paired { return stream.original(data) }
        guard let i = data["seratoDeck"] as? Int,
              let row = entries.first(where: { $0["deck"] as? Int == i }),
              (data["seratoEntryID"] == nil || row["entryID"] as? Int == data["seratoEntryID"] as? Int),
              row["title"] as? String == data["title"] as? String,
              row["started"] as? Double == data["seratoStart"] as? Double,
              let path = row["path"] as? String, path.hasPrefix("/"),
              FileManager.default.isReadableFile(atPath:path) else {return nil}
        let url=URL(fileURLWithPath:path)
        guard ["mp3","m4a","aiff","aif","aifc","ogg","wav","flac","aac","wave","caf","mp4"].contains(url.pathExtension.lowercased()) else {return nil}
        return url
    }
}
