import Foundation
import AVFoundation
import AudioToolbox

/// Owned by SeratoSource on the main queue. A new song arrives as a burst of
/// independent OSC messages, often with the file path first and Valid last.
final class SeratoDeckStream {
    typealias Row = [String: Any]

    private struct Transport {
        var position: Double?
        var sequence = 0
        var rate = 0.0
        var bpm = 0.0
        var looping = false
        var rolling = false
        var beats = 0.0
    }

    private final class Deck {
        var entryID = 0
        var started = 0.0
        var title = "", artist = "", album = "", path = ""
        var duration = 0.0
        var valid: Bool?
        var transport = Transport()
        var pending = [String: String]()
        var incoming: Transport?
        var published: Row?

        // If this burst only edits tags, keep the existing deck status. On
        // a replacement, carry only the signals actually seen in the burst.
        func updateTransport(_ apply: (inout Transport) -> Void) {
            apply(&transport)
            if var next = incoming {
                apply(&next)
                incoming = next
            }
        }

        func snapshot(_ index: Int) -> Row? {
            // Never send the next record's playhead under the outgoing ID.
            if incoming != nil { return published }
            guard valid != false, !title.isEmpty, entryID != 0 else {
                published = nil
                return nil
            }
            let t = transport
            var row: Row = ["deck":index, "entryID":entryID, "started":started,
                            "title":title, "artist":artist, "album":album,
                            "duration":duration, "bpm":t.bpm, "rate":t.rate,
                            "loop":t.looping || t.rolling, "beats":t.beats, "sequence":t.sequence]
            if let position = t.position { row["position"] = position }
            published = row
            return row
        }
    }

    private let files = DispatchQueue(label:"syncninja.serato.remote.audio",qos:.utility)
    private var decks = (0..<4).map { _ in Deck() }
    private var nextID = -1_000_000_000 // History uses positive IDs, OCR counts down from -1.
    private var sequence = 0
    private var nextFrame = DispatchTime.now()
    private var send: DispatchWorkItem?
    var onSnapshot: (([Row]) -> Void)?

    // These positions belong to the mixer, not to a song or its playhead.
    // Serato sends them on pairing and then only when a control changes.
    private var cross: Double?
    private var up = [String:Double]()
    var mixer: Row {
        var data: Row = ["up":up]
        if let cross { data["cross"] = cross }
        return data
    }

    func receiveMixer(_ address: String, _ args: [Any], paired: Bool) {
        guard let value = (args.last as? NSNumber)?.doubleValue,
              value.isFinite, (0...1).contains(value) else { return }
        switch address {
        case "/Status/Video/Mixer/Crossfader":
            guard args.count == 1, cross != value else { return }
            cross = value
        case "/Status/Video/Deck/Mixer/Upfader":
            guard args.count == 2, let index = args[0] as? Int,
                  decks.indices.contains(index), up[String(index)] != value else { return }
            up[String(index)] = value
        default: return
        }
        // A fader alone cannot establish a deck connection or restart a clock.
        if paired { publish() }
    }

    func reset() {
        send?.cancel()
        send = nil
        nextFrame = .now()
        cross = nil
        up.removeAll()
        // Pending metadata timers and file results hold weak deck references.
        decks = (0..<4).map { _ in Deck() }
    }

    // Empty decks report Valid=false interleaved with the initial metadata.
    // Allow the four decks to settle before handing off from history.
    func initialSnapshot() {
        nextFrame = .now() + .milliseconds(105)
        publish()
    }

    private func publish() {
        guard send == nil else { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.send = nil
            self.nextFrame = .now() + .milliseconds(20)
            let rows = self.decks.enumerated().compactMap { $1.snapshot($0) }
            self.onSnapshot?(rows)
        }
        send = work
        DispatchQueue.main.asyncAfter(deadline:nextFrame, execute:work)
    }

    private func beginChange(_ d: Deck) {
        guard d.incoming == nil else { return }
        d.incoming = Transport()
        DispatchQueue.main.asyncAfter(deadline:.now() + .milliseconds(90)) { [weak self,weak d] in
            guard let self, let d else { return }
            self.commit(d)
        }
    }

    private func commit(_ d: Deck) {
        guard let incoming = d.incoming else { return }
        let fields = d.pending
        d.pending = [:]
        d.incoming = nil
        let differentPath = fields["Filepath"].map { !d.path.isEmpty && $0 != d.path } ?? false
        let differentTitle = fields["Title"].map { !d.title.isEmpty && $0 != d.title } ?? false
        let sameFile = !d.path.isEmpty && fields["Filepath"] == d.path
        let replaced = differentPath || (differentTitle && !sameFile)
        if replaced {
            d.entryID = 0
            d.title = ""; d.artist = ""; d.album = ""; d.path = ""
            d.duration = 0
        }
        if replaced { d.transport = incoming }
        d.title = fields["Title"] ?? d.title
        d.artist = fields["Artist"] ?? d.artist
        d.album = fields["Album"] ?? d.album
        let previousPath = d.path
        d.path = fields["Filepath"] ?? d.path
        if d.valid != false && !d.title.isEmpty && d.entryID == 0 {
            nextID -= 1
            d.entryID = nextID
            d.started = Date().timeIntervalSince1970
        }
        if !d.path.isEmpty && d.path != previousPath { inspect(d) }
        publish()
    }

    @discardableResult
    func receive(_ address:String, _ args:[Any]) -> Bool {
        guard let index = args.first as? Int, decks.indices.contains(index), args.count >= 2 else { return false }
        let d = decks[index]
        switch address {
        case "/Status/Deck/Song/Filepath", "/Status/Deck/Song/Artist",
             "/Status/Deck/Song/Album", "/Status/Deck/Song/Title":
            guard let value = args[1] as? String, let key = address.split(separator:"/").last else { return false }
            let path = key == "Filepath"
            guard value.utf8.count <= (path ? 4096 : 2048), !value.utf8.contains(0) else { return false }
            beginChange(d)
            d.pending[String(key)] = path ? value : value.trimmingCharacters(in:.whitespacesAndNewlines)
        case "/Status/Deck/Song/Valid":
            guard let flag = args[1] as? NSNumber else { return false }
            if !flag.boolValue {
                decks[index] = Deck()
                decks[index].valid = false
                if d.published != nil { publish() }
            } else if d.valid != true {
                d.valid = true
                beginChange(d)
            }
        case "/Status/Deck/Playhead":
            guard args.count >= 4,
                  let position = (args[1] as? NSNumber)?.doubleValue, position.isFinite,
                  let rate = (args[2] as? NSNumber)?.doubleValue, rate.isFinite,
                  let bpm = (args[3] as? NSNumber)?.doubleValue, bpm.isFinite else { return false }
            sequence += 1
            d.updateTransport { t in
                t.position = position; t.sequence = sequence; t.rate = rate; t.bpm = max(0,bpm)
            }
            if d.incoming == nil && d.entryID != 0 { publish() }
        case "/Status/Deck/Loop/BeatLength", "/Status/Deck/Loop/AutoLoopOn", "/Status/Deck/Loop/LoopRollOn":
            guard let value = args[1] as? NSNumber, value.doubleValue.isFinite else { return false }
            d.updateTransport { t in
                switch address {
                case "/Status/Deck/Loop/BeatLength": t.beats = max(0,value.doubleValue)
                case "/Status/Deck/Loop/LoopRollOn": t.rolling = value.boolValue
                default: t.looping = value.boolValue
                }
            }
            if d.incoming == nil && d.entryID != 0 { publish() }
        default: return false
        }
        return true
    }

    // The path is native-only. Check again when the WebView asks for a file,
    // since a removable volume or track may have changed since loading.
    static func audioURL(_ path: String) -> URL? {
        guard path.hasPrefix("/"), !path.utf8.contains(0), !path.split(separator:"/").contains("..") else { return nil }
        let url = URL(fileURLWithPath:path, isDirectory:false)
        var info = stat()
        guard ["mp3","m4a","aiff","aif","aifc","ogg","wav","flac","aac","wave","caf","mp4"].contains(url.pathExtension.lowercased()),
              lstat(path, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
              info.st_size > 0, info.st_size <= 8_589_934_592, info.st_flags & UInt32(SF_DATALESS) == 0,
              (try? url.resourceValues(forKeys:[.volumeIsLocalKey]).volumeIsLocal) == true,
              FileManager.default.isReadableFile(atPath:path) else { return nil }
        return url
    }

    func original(_ data: Row) -> URL? {
        guard let index = data["seratoDeck"] as? Int, decks.indices.contains(index) else { return nil }
        let d = decks[index]
        guard d.entryID != 0, d.valid != false, d.entryID == data["seratoEntryID"] as? Int,
              d.started == data["seratoStart"] as? Double, d.title == data["title"] as? String else { return nil }
        return Self.audioURL(d.path)
    }

    private func inspect(_ deck: Deck) {
        let path = deck.path
        files.async { [weak self,weak deck] in
            guard deck != nil, let url = Self.audioURL(path),
                  let audio = try? AVAudioFile(forReading:url), audio.length > 0,
                  audio.fileFormat.sampleRate > 0 else { return }
            let duration = Double(audio.length) / audio.fileFormat.sampleRate
            guard duration.isFinite, duration > 0 else { return }
            let album = Self.albumName(url)
            DispatchQueue.main.async { [weak self,weak deck] in
                guard let self, let deck, deck.path == path else { return }
                deck.duration = duration
                if deck.album.isEmpty { deck.album = album }
                if deck.incoming == nil { self.publish() }
            }
        }
    }

    private static func albumName(_ url:URL) -> String {
        var ref:AudioFileID?
        guard AudioFileOpenURL(url as CFURL,.readPermission,0,&ref) == noErr, let ref else { return "" }
        defer {AudioFileClose(ref)}
        var raw:Unmanaged<CFDictionary>?
        var size = UInt32(MemoryLayout.size(ofValue:raw))
        guard AudioFileGetProperty(ref,kAudioFilePropertyInfoDictionary,&size,&raw) == noErr,
              let tags = raw?.takeRetainedValue() as? [String:Any],
              let value = tags[kAFInfoDictionary_Album] as? String else { return "" }
        return String(value.prefix(512))
    }
}
