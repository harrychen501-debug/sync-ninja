import AppKit
import AVFoundation
import SQLite3

/// Serato DJ Pro 5 records deck metadata, not a playhead. A history entry
/// can remain open while a deck is paused or cued.
final class SeratoHistory {
    private let database: URL
    private let launchDate: () -> Date?
    private var durations = [String: (stamp: String, seconds: Double)]()

    convenience init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        self.init(database: support.appendingPathComponent("Serato/Library/master.sqlite")) {
            NSRunningApplication.runningApplications(withBundleIdentifier: "com.serato.seratodj")
                .filter { !$0.isTerminated }.compactMap { $0.launchDate }.max()
        }
    }

    init(database: URL, launchDate: @escaping () -> Date?) {
        self.database = database
        self.launchDate = launchDate
    }

    // Check for a closed entry *after* selecting the last one on each deck:
    // some old entries retain end_time = -1 even after being superseded.
    private static let query = """
        WITH latest AS (
            SELECT id, start_time, end_time FROM history_session ORDER BY id DESC LIMIT 1
        ), slots AS (
            SELECT MAX(h.id) AS entry_id
            FROM latest s JOIN history_entry h ON h.session_id = s.id
            WHERE IFNULL(s.end_time, -1) <= 0 AND s.start_time BETWEEN ?1 AND ?2
              AND h.deck IN ('1','2','3','4')
            GROUP BY h.deck
        )
        SELECT h.deck, COALESCE(NULLIF(h.name,''), a.name),
               COALESCE(NULLIF(h.artist,''), a.artist), COALESCE(NULLIF(h.album,''), a.album),
               h.portable_id, c.database_uri, h.file_name, COALESCE(NULLIF(h.bpm,0), a.bpm),
               COALESCE(NULLIF(h.length_ms,0)/1000.0, NULLIF(a.length_ms,0)/1000.0,
                        h.length_sec, a.length_sec), h.start_time, h.played, h.id
        FROM slots JOIN history_entry h ON h.id = slots.entry_id
        LEFT JOIN connection c ON c.location_id = h.location_id
        LEFT JOIN asset a ON a.id = h.asset_id AND a.location_id = h.location_id
                          AND a.portable_id = h.portable_id
        WHERE IFNULL(h.end_time, -1) <= 0 AND h.start_time BETWEEN ?1 AND ?2
        ORDER BY h.start_time DESC, h.id DESC
        """

    // portable_id is volume-relative. file_name alone contains no directories.
    private static func original(_ portable: String, library: String) -> String {
        let parts = portable.split(separator: "/")
        guard !parts.isEmpty, !parts.contains(".."), !parts.contains("."),
              !portable.contains(":/") else { return "" }
        let relative = parts.joined(separator: "/")
        if library.hasSuffix("/root.sqlite") { return "/" + relative }
        let suffix = "/_Serato_/Library/location.sqlite"
        guard library.hasPrefix("/Volumes/"), library.hasSuffix(suffix) else { return "" }
        let volume = library.dropLast(suffix.count)
        guard volume.split(separator: "/").count == 2,
              !volume.hasSuffix("/.."), !volume.hasSuffix("/.") else { return "" }
        return volume + "/" + relative
    }

    // Some freshly loaded tracks have no length in either Serato table.
    // Run on the source's serial metadata queue, after closing the SQLite
    // snapshot. Only inspect on-disk audio files and keep no open handles.
    private func audioDuration(_ path: String) -> Double {
        guard path.hasPrefix("/") else { return 0 }
        let url = URL(fileURLWithPath: path, isDirectory: false)
        var info = stat()
        guard ["mp3","m4a","aiff","aif","aifc","wav","wave","caf","flac","aac","ogg","mp4"]
                .contains(url.pathExtension.lowercased()),
              lstat(path, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_size > 0,
              info.st_flags & UInt32(SF_DATALESS) == 0 else { return 0 }
        let m = info.st_mtimespec
        let stamp = "\(info.st_dev)/\(info.st_ino)/\(info.st_size)/\(m.tv_sec)/\(m.tv_nsec)"
        if let cached = durations[path], cached.stamp == stamp { return cached.seconds }
        var seconds = 0.0
        if (try? url.resourceValues(forKeys: [.volumeIsLocalKey]).volumeIsLocal) == true,
           let audio = try? AVAudioFile(forReading: url), audio.length > 0, audio.fileFormat.sampleRate > 0 {
            let length = Double(audio.length) / audio.fileFormat.sampleRate
            if length.isFinite { seconds = length }
        }
        if durations.count >= 12 { durations.removeAll(keepingCapacity: true) }
        durations[path] = (stamp, seconds)
        return seconds
    }

    func snapshot() -> [[String: Any]] {
        var rows = readEntries()
        for i in rows.indices where rows[i]["duration"] as? Double == 0 {
            if let path = rows[i]["path"] as? String {
                rows[i]["duration"] = audioDuration(path)
            }
        }
        return rows
    }

    private func readEntries() -> [[String: Any]] {
        guard let launched = launchDate() else { return [] }
        let files = FileManager.default
        let wal = files.fileExists(atPath: database.path + "-wal")
        // Never initialise SQLite sidecars for Serato. In WAL mode wait for
        // the writer's shared index. A stand-alone snapshot needs no locks.
        guard !wal || files.fileExists(atPath: database.path + "-shm") else { return [] }
        let uri = database.absoluteString + (wal ? "?mode=ro" : "?mode=ro&immutable=1")
        let flags = SQLITE_OPEN_READONLY | SQLITE_OPEN_URI | SQLITE_OPEN_PRIVATECACHE | SQLITE_OPEN_NOFOLLOW
        var db: OpaquePointer?, statement: OpaquePointer?
        defer { sqlite3_finalize(statement); sqlite3_close(db) }
        guard sqlite3_open_v2(uri, &db, flags, nil) == SQLITE_OK,
              sqlite3_db_readonly(db, "main") == 1,
              sqlite3_exec(db, "PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;", nil, nil, nil) == SQLITE_OK,
              sqlite3_prepare_v2(db, Self.query, -1, &statement, nil) == SQLITE_OK else { return [] }

        sqlite3_bind_int64(statement, 1, Int64(launched.timeIntervalSince1970))
        sqlite3_bind_int64(statement, 2, Int64(Date().timeIntervalSince1970))
        func text(_ column: Int32) -> String {
            guard let p = sqlite3_column_text(statement, column) else { return "" }
            return String(cString: p)
        }
        func positive(_ column: Int32) -> Double {
            let n = sqlite3_column_double(statement, column)
            return n.isFinite && n > 0 ? n : 0
        }
        var result: [[String: Any]] = []
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW:
                let path = Self.original(text(4), library: text(5))
                var title = text(1).trimmingCharacters(in: .whitespacesAndNewlines)
                if title.isEmpty, !path.isEmpty { title = (text(6) as NSString).deletingPathExtension }
                guard !title.isEmpty else { continue }
                result.append(["deck": Int(sqlite3_column_int(statement,0)) - 1, "title": title,
                               "artist": text(2), "album": text(3), "path": path, "bpm": positive(7),
                               "duration": positive(8), "started": positive(9),
                               "played": sqlite3_column_int(statement,10) != 0,
                               "entryID": Int(sqlite3_column_int64(statement,11))])
            case SQLITE_DONE: return result
            default: return []
            }
        }
    }
}
