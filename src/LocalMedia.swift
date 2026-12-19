import AVFoundation
import Darwin
import CoreServices
import ImageIO
import UniformTypeIdentifiers

/// Match djay track metadata to a local audio file. The lock protects the
/// metadata LRU. Only the serial analysis queue accesses the audio cache.
final class LocalMedia: @unchecked Sendable {
    private let search: OperationQueue = {
        let q = OperationQueue()
        q.maxConcurrentOperationCount = 4 // Allow all four decks to preload independently.
        q.qualityOfService = .userInitiated
        return q
    }()
    private let analysis = DispatchQueue(label: "syncninja.envelopes", qos: .utility)
    private var envelopes: [String: Signals] = [:] // Access only on analysis.

    private struct LookupKey: Equatable {
        let title, artist, album: String
        let duration: Double
        let folder, file: URL?
    }
    private struct Match {
        let url: URL
        let genre, cacheKey: String
        var cover: String
        let rank: (album: Int, art: Int, durationError: Double)
    }
    private let lock = NSLock()
    private var recent: [(LookupKey, Match)] = []

    // Check the actual file each time. A cached URL resource value can survive
    // a trip through another drive mounted at the same path.
    private static func fingerprint(_ url: URL) -> String? {
        var info = stat()
        guard url.isFileURL, stat(url.path, &info) == 0,
              (info.st_mode & S_IFMT) == S_IFREG, info.st_size > 0 else { return nil }
        let mod = info.st_mtimespec
        return "\(url.path)/\(info.st_dev)/\(info.st_ino)/\(info.st_size)/\(mod.tv_sec)/\(mod.tv_nsec)"
    }

    private func cached(_ key: LookupKey) -> Match? {
        let value = lock.withLock { recent.first(where: { $0.0 == key })?.1 }
        guard let value, Self.fingerprint(value.url) == value.cacheKey else { return nil }
        return value
    }

    private func remember(_ key: LookupKey, match: Match) {
        guard !match.cover.isEmpty else { return }
        lock.withLock {
            recent.removeAll { $0.0 == key }
            recent.append((key, match))
            if recent.count > 12 { recent.removeFirst() }
        }
    }

    func lookup(title: String, artist: String, album: String = "", duration: Double, folder: URL?, file: URL?,
                resolved: ((URL, String) -> Void)? = nil,
                callback: @escaping ([String: Any]) -> Void) {
        Task(priority: .userInitiated) { [self] in
            let key = LookupKey(title: title, artist: artist, album: album, duration: duration, folder: folder, file: file)
            // Warm hits should never wait behind a Spotlight query or long song.
            let match: Match
            if let hit = cached(key) {
                match = hit
            } else {
                let result: Match? = await withCheckedContinuation { continuation in
                    search.addOperation {
                        let q = Query(title: title, artist: artist, album: album, duration: duration)
                        continuation.resume(returning: Self.locate(q, folder: folder, file: file))
                    }
                }
                guard var found = result else {
                    DispatchQueue.main.async { callback(["found": false, "done": true]) }
                    return
                }
                if found.cover.isEmpty { found.cover = await Self.alternateArtwork(found.url) }
                match = found
            }
            remember(key, match: match)
            DispatchQueue.main.async {
                resolved?(match.url, match.cacheKey)
                callback(["found": true, "done": false, "name": match.url.lastPathComponent,
                          "genre": match.genre, "cover": match.cover])
            }
            // Sidecars may be large or on a separate filesystem. Always deliver
            // the cover first. Lyrics are read afresh even for a cached track.
            if let lyrics = Self.sidecar(match.url) {
                DispatchQueue.main.async { callback(["found": true, "done": false, "sidecar": lyrics]) }
            }
            let lyrics = await Self.timedMetadata(match.url)
            if !lyrics.isEmpty {
                DispatchQueue.main.async { callback(["found": true, "done": false, "timedTags": lyrics]) }
            }
            analysis.async { [self] in
                let signal = envelopes[match.cacheKey] ?? (try? Self.read(match.url)) ?? Signals()
                if !signal.wave.isEmpty {
                    if envelopes.count >= 12, let key = envelopes.keys.first { envelopes[key] = nil }
                    envelopes[match.cacheKey] = signal
                }
                DispatchQueue.main.async {
                    callback(["found": true, "done": true, "wave": signal.wave,
                              "bass": signal.bass, "attack": signal.attack, "lowShare": signal.lowShare,
                              "lowRMS": signal.lowRMS])
                }
            }
        }
    }

    private static let formats: Set<String> = ["mp3", "m4a", "aac", "aif", "aiff", "aifc", "wav", "wave", "flac", "caf"]

    private static func key(_ text: String) -> String {
        let folded = text.folding(options: [.widthInsensitive, .caseInsensitive, .diacriticInsensitive],
                                  locale: Locale(identifier: "en_US_POSIX"))
        return folded.components(separatedBy: CharacterSet.alphanumerics.inverted).joined()
    }

    private struct Query {
        let title, artist, album, pattern, fallback, artistFolder: String
        let duration: Double

        init(title: String, artist: String, album: String, duration: Double) {
            self.title = key(title)
            self.artist = key(artist)
            self.artistFolder = artist.trimmingCharacters(in: .whitespacesAndNewlines)
            self.album = album.trimmingCharacters(in: .whitespacesAndNewlines)
            self.duration = duration.isFinite && duration > 0 ? duration : 0
            // Only letters and digits enter the Spotlight predicate.
            let words = title.components(separatedBy: CharacterSet.alphanumerics.inverted)
                .filter { !$0.isEmpty }.prefix(12)
            pattern = words.joined(separator: "*")
            fallback = words.max { $0.count < $1.count } ?? ""
        }

        func albumRank(_ info: [String: Any]) -> Int {
            let tag = (info[kAFInfoDictionary_Album] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if album.isEmpty || tag.caseInsensitiveCompare(album) == .orderedSame { return 0 }
            if tag.isEmpty { return 2 }
            return key(tag) == key(album) ? 1 : 3
        }

        func matches(_ info: [String: Any], seconds: Double, stem: String) -> Bool {
            if duration > 0 && abs(seconds - duration) > min(2, max(0.55, duration * 0.01)) { return false }
            let name = key(info[kAFInfoDictionary_Title] as? String ?? "")
            let performer = key(info[kAFInfoDictionary_Artist] as? String ?? "")
            // Don't collapse alternate edits, remixes or featured artists.
            if !name.isEmpty && name != title { return false }
            if !artist.isEmpty && !performer.isEmpty && artist != performer { return false }
            if !name.isEmpty && !artist.isEmpty && !performer.isEmpty { return true }
            guard duration > 0 else { return false }
            if !name.isEmpty && artist.isEmpty { return true }
            let file = key(stem)
            let both = file == artist + title || file == title + artist
            return both || (file == title && (artist.isEmpty || artist == performer))
        }
    }

    private static func locate(_ q: Query, folder: URL?, file: URL?) -> Match? {
        // A file picked in the open panel deliberately overrides the tag match.
        if let file { return inspect(file, query: nil) }
        guard !q.title.isEmpty, !q.pattern.isEmpty else { return nil }
        let fm = FileManager.default
        var scopes = folder.map { [$0] } ?? ([.musicDirectory, .downloadsDirectory, .desktopDirectory] as [FileManager.SearchPathDirectory])
            .flatMap { fm.urls(for: $0, in: .userDomainMask) }
        // Limit automatic discovery to local, browsable drives. Search the
        // specific album directory or Spotlight, never the whole volume.
        var localDrives: [URL] = []
        if folder == nil && !q.artist.isEmpty && q.duration > 0 {
            let keys: Set<URLResourceKey> = [.volumeIsLocalKey, .volumeIsBrowsableKey]
            for drive in fm.mountedVolumeURLs(includingResourceValuesForKeys: Array(keys),
                                               options: [.skipHiddenVolumes]) ?? [] {
                guard drive.path.hasPrefix("/Volumes/"),
                      let attrs = try? drive.resourceValues(forKeys: keys),
                      attrs.volumeIsLocal == true, attrs.volumeIsBrowsable != false,
                      drive.resolvingSymlinksInPath().path != "/" else { continue }
                localDrives.append(drive)
                scopes.append(drive)
            }
        }
        let roots = scopes.filter { $0.isFileURL }.map { $0.standardizedFileURL.resolvingSymlinksInPath() }
        guard !roots.isEmpty else { return nil }

        var seen = Set<String>()
        var first: Match?
        func consider(_ url: URL) -> Bool {
            guard formats.contains(url.pathExtension.lowercased()) else { return false }
            let local = url.standardizedFileURL.resolvingSymlinksInPath()
            guard roots.contains(where: { local.path.hasPrefix($0.path + "/") }),
                  seen.insert(local.path).inserted,
                  let found = inspect(local, query: q) else { return false }
            // A library can have several copies with identical song tags.
            // Prefer the release sent by djay, then art and the closest duration.
            if first.map({ found.rank < $0.rank }) ?? true { first = found }
            return found.rank.album == 0 && found.rank.art == 0 && found.rank.durationError < 0.01
        }

        // Exported DJ libraries often keep this exact album layout. Probe
        // only that album on local disks. Verify every candidate normally.
        let parts = [q.artistFolder, q.album].map { $0.replacingOccurrences(of: "/", with: "_") }
        if parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && $0.utf8.count <= 255 &&
                             $0.rangeOfCharacter(from: .controlCharacters) == nil }) {
            for root in localDrives {
                let album = root.appendingPathComponent("Contents", isDirectory: true)
                    .appendingPathComponent(parts[0], isDirectory: true)
                    .appendingPathComponent(parts[1], isDirectory: true)
                guard album.resolvingSymlinksInPath().path == album.path,
                      let entries = fm.enumerator(at: album, includingPropertiesForKeys: nil,
                          options: [.skipsSubdirectoryDescendants, .skipsHiddenFiles]) else { continue }
                for case let url as URL in entries.prefix(192) {
                    guard formats.contains(url.pathExtension.lowercased()),
                          key(url.deletingPathExtension().lastPathComponent).contains(q.title) else { continue }
                    if consider(url) { return first }
                }
            }
            // Some sources only send whole seconds. Don't skip a closer
            // match unless the filename, release and rounded time all agree.
            if let rank = first?.rank, rank.album == 0, rank.art == 0,
               q.duration.rounded() == q.duration, rank.durationError < 0.5 { return first }
        }

        func indexedSearch(_ pattern: String) -> Bool {
            // Trailing punctuation (e.g. the ')' in a featured credit) must
            // be allowed in both fields. Query.matches verifies the full tags.
            let predicate = "kMDItemContentTypeTree == \"public.audio\" && " +
                "(kMDItemTitle == \"*\(pattern)*\"cd || kMDItemFSName == \"*\(pattern)*\"cd)"
            guard let query = MDQueryCreate(nil, predicate as CFString, nil, nil) else { return false }
            MDQuerySetSearchScope(query, roots.map(\.path) as CFArray, 0)
            MDQuerySetMaxCount(query, 48)
            if MDQueryExecute(query, CFOptionFlags(kMDQuerySynchronous.rawValue)) {
                for i in 0..<MDQueryGetResultCount(query) {
                    guard let ref = MDQueryGetResultAtIndex(query, i) else { continue }
                    let item = Unmanaged<MDItem>.fromOpaque(ref).takeUnretainedValue()
                    if let path = MDItemCopyAttribute(item, kMDItemPath) as? String,
                       consider(URL(fileURLWithPath: path)) { return true }
                }
            }
            return false
        }
        if indexedSearch(q.pattern) { return first }
        if first == nil, q.pattern != q.fallback, !q.fallback.isEmpty,
           indexedSearch(q.fallback) { return first }
        // A DJ may explicitly choose a non-indexed drive. Only in that case
        // perform a bounded fallback search inside the selected music folder.
        if first == nil, folder != nil, let root = roots.first,
           let files = fm.enumerator(at: root, includingPropertiesForKeys: nil,
                                     options: [.skipsHiddenFiles, .skipsPackageDescendants]) {
            var other: [URL] = []
            for case let url as URL in files.prefix(8000) {
                guard formats.contains(url.pathExtension.lowercased()) else { continue }
                if key(url.deletingPathExtension().lastPathComponent).contains(q.title) {
                    if consider(url) { return first }
                    if seen.count >= 96 { break }
                } else if other.count < 32 { other.append(url) }
            }
            if first == nil {
                for url in other where consider(url) { break }
            }
        }
        return first
    }

    private static func inspect(_ url: URL, query: Query?) -> Match? {
        guard let stamp = fingerprint(url),
              let stat = try? url.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey]),
              stat.ubiquitousItemDownloadingStatus != .notDownloaded else { return nil }
        var ref: AudioFileID?
        guard AudioFileOpenURL(url as CFURL, .readPermission, 0, &ref) == noErr, let ref else { return nil }
        defer { AudioFileClose(ref) }

        var raw: Unmanaged<CFDictionary>?
        var bytes = UInt32(MemoryLayout.size(ofValue: raw))
        AudioFileGetProperty(ref, kAudioFilePropertyInfoDictionary, &bytes, &raw)
        let info = (raw?.takeRetainedValue() as? [String: Any]) ?? [:]
        var seconds = 0.0
        bytes = UInt32(MemoryLayout.size(ofValue: seconds))
        AudioFileGetProperty(ref, kAudioFilePropertyEstimatedDuration, &bytes, &seconds)
        guard seconds.isFinite, seconds > 0 else { return nil }
        if let query, !query.matches(info, seconds: seconds, stem: url.deletingPathExtension().lastPathComponent) {
            return nil
        }
        var art: Unmanaged<CFData>?
        bytes = UInt32(MemoryLayout.size(ofValue: art))
        AudioFileGetProperty(ref, kAudioFilePropertyAlbumArtwork, &bytes, &art)
        let image = art.map { $0.takeRetainedValue() as Data }.flatMap(thumbnail) ?? ""
        let tag = String((info[kAFInfoDictionary_Genre] as? String ?? "").prefix(96))
        let genre = tag.rangeOfCharacter(from:.controlCharacters) == nil && !tag.contains("�") ? tag : ""
        let rank = (query?.albumRank(info) ?? 0, image.isEmpty ? 1 : 0, abs(seconds - (query?.duration ?? seconds)))
        return Match(url: url, genre: genre, cacheKey: stamp, cover: image, rank: rank)
    }

    // ID3 APIC tags on MP3 / AIFF can be visible to AVFoundation even when
    // AudioToolbox returns no album art.
    private static func alternateArtwork(_ url: URL) async -> String {
        let metadata = try? await AVURLAsset(url: url).load(.commonMetadata)
        for item in metadata ?? [] where item.commonKey == .commonKeyArtwork {
            if let data = try? await item.load(.dataValue), let image = thumbnail(data) { return image }
        }
        return ""
    }

    // A tag called UNSYNCEDLYRICS can still contain enhanced LRC. Judge it
    // by its timestamps, not the field name. Never send the whole tag list
    // (or audio) across the bridge. WebKit validates the actual syntax.
    static func timedMetadata(_ url: URL) async -> [String] {
        let asset = AVURLAsset(url: url)
        var texts = [String]()
        var budget = 4_000_000
        func accept(_ raw: String?) {
            guard let raw, !raw.isEmpty, raw.utf8.count < budget else { return }
            let s = raw.replacingOccurrences(of: "\u{0}", with: "")
            guard s.contains("-->") || s.contains("<tt") || s.contains(":tt") ||
                s.range(of: #"\[[0-9]{1,5}:[0-9]{1,2}"#, options: .regularExpression) != nil,
                !texts.contains(s) else { return }
            budget -= s.utf8.count
            texts.append(s)
        }
        let metadata = (try? await asset.load(.metadata)) ?? []
        for item in metadata.prefix(512) {
            let key = (item.identifier?.rawValue ?? "").lowercased()
            let field = String(key.split(separator: "/").last ?? "")
            guard field.contains("lyric") || field == "uslt" || field == "sylt" ||
                  field == "©lyr" || field == "%a9lyr" else { continue }
            accept(try? await item.load(.stringValue))
            if texts.count >= 6 { break }
        }
        if texts.isEmpty { accept(try? await asset.load(.lyrics)) }
        return texts
    }

    private static func sidecar(_ url: URL) -> String? {
        for ext in ["ttml", "lrc", "srt", "vtt"] {
            let file = url.deletingPathExtension().appendingPathExtension(ext)
            guard let stat = try? file.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey]),
                  stat.isRegularFile == true, stat.isSymbolicLink != true,
                  let size = stat.fileSize, size > 0, size < 4_000_000,
                  let data = try? Data(contentsOf: file), data.count < 4_000_000,
                  let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .utf16),
                  !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { continue }
            return text
        }
        return nil
    }

    private static func thumbnail(_ data: Data) -> String? {
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 960]
        let result = NSMutableData()
        guard data.count < 32_000_000,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let output = CGImageDestinationCreateWithData(result, UTType.jpeg.identifier as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImage(output, image, [kCGImageDestinationLossyCompressionQuality: 0.81] as CFDictionary)
        guard CGImageDestinationFinalize(output) else { return nil }
        return "data:image/jpeg;base64," + result.base64EncodedString()
    }

    private struct Signals {
        var wave: [Float] = []
        var bass: [Float] = []
        var attack: [Float] = []
        var lowShare: [Float] = []
        var lowRMS: [Float] = []

        static func normalize(_ values: [Float]) -> [Float] {
            guard !values.isEmpty else { return [] }
            let sorted = values.sorted()
            let reference = max(0.002, sorted[sorted.count * 98 / 100], (sorted.last ?? 0) * 0.20)
            return values.map { min(1, $0 / reference) }
        }
    }

    // One bin every 40 ms. This measures energy and attacks, not drum stems.
    // Read blockwise so memory use does not scale with raw audio duration.
    private static func read(_ url: URL) throws -> Signals {
        let file = try AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false)
        let format = file.processingFormat, rate = format.sampleRate, length = file.length
        let channels = min(2, Int(format.channelCount))
        guard (8000...384000).contains(rate), channels > 0,
              length > 0, Double(length) <= rate * 3600,
              let block = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(ceil(rate / 25))) else {
            return Signals()
        }
        let pole = Float(1 - exp(-2 * Double.pi * 145 / rate))
        var lo = [Float](repeating: 0, count: channels), low = lo, prev = lo
        var lastBass: Float = 0, lastTop: Float = 0
        var bins = Signals()
        for i in 0..<90000 {
            let end = min(length, Int64((Double(i + 1) * rate / 25).rounded()))
            let remaining = end - file.framePosition
            guard remaining > 0, remaining <= Int64(block.frameCapacity) else { break }
            // Some compressed streams overestimate length by encoder padding.
            // Preserve complete bins if the decoder signals EOF early.
            do { try file.read(into: block, frameCount: AVAudioFrameCount(remaining)) }
            catch { break }
            let count = Int(block.frameLength)
            guard count > 0, let data = block.floatChannelData else { break }
            var total: Float = 0, bass: Float = 0, top: Float = 0
            for c in 0..<channels {
                let channel = data[c]
                var l1 = lo[c], l2 = low[c], previous = prev[c]
                for j in 0..<count {
                    let sample = channel[j]
                    let x = sample.isFinite ? min(4, max(-4, sample)) : 0
                    l1 += pole * (x - l1)
                    l2 += pole * (l1 - l2)
                    let diff = x - previous
                    total += x * x
                    bass += l2 * l2
                    top += diff * diff
                    previous = x
                }
                lo[c] = l1
                low[c] = l2
                prev[c] = previous
            }
            let scale = 1 / Float(channels * count)
            let b = sqrt(bass * scale), h = sqrt(top * scale)
            bins.wave.append(sqrt(total * scale))
            // Low-frequency RMS relative to the full band, before track normalization.
            // Keep sustained bass here. The separate transient channel drives kicks.
            bins.lowShare.append(total > 0.000001 ? min(1, sqrt(bass / total)) : 0)
            bins.lowRMS.append(b)
            bins.bass.append(max(0, b - 0.88 * lastBass))
            bins.attack.append(max(0, h - 0.90 * lastTop))
            lastBass = max(b, lastBass * 0.78)
            lastTop = max(h, lastTop * 0.78)
            if count < remaining { break }
        }
        return Signals(wave: Signals.normalize(bins.wave), bass: Signals.normalize(bins.bass),
                       attack: Signals.normalize(bins.attack), lowShare: bins.lowShare, lowRMS:bins.lowRMS)
    }
}
