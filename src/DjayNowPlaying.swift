import AppKit
import Darwin

/// djay publishes one track here. Its Time field is the full track duration.
/// Deck identity and playhead must be established separately from OSC.
enum DjayNowPlaying {
    static func current() -> [String: Any]? {
        let launches = NSWorkspace.shared.runningApplications.compactMap { app -> Date? in
            guard !app.isTerminated, app.activationPolicy == .regular,
                  app.bundleIdentifier?.lowercased().hasPrefix("com.algoriddim.djay") == true
            else { return nil }
            return app.launchDate
        }
        guard let launch = launches.max() else { return nil }
        let file = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Music/djay/djay Media Library.djayMediaLibrary/NowPlaying.txt")
        return read(file, since: launch)
    }

    static func read(_ file: URL, since launch: Date) -> [String: Any]? {
        guard file.isFileURL else { return nil }
        let fd = Darwin.open(file.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
        guard fd >= 0 else { return nil }
        defer { Darwin.close(fd) }
        var before = stat(), after = stat()
        guard fstat(fd, &before) == 0, before.st_mode & S_IFMT == S_IFREG,
              before.st_size > 0, before.st_size <= 16 * 1024 else { return nil }
        let stamp = before.st_mtimespec
        let modified = Double(stamp.tv_sec) + Double(stamp.tv_nsec) / 1e9
        guard modified >= launch.timeIntervalSince1970 else { return nil }

        // Bound the read to the observed size and discard a racing rewrite or
        // atomic replacement. A later poll can pick up the complete record.
        var bytes = [UInt8](repeating: 0, count: Int(before.st_size))
        let n = bytes.withUnsafeMutableBytes { Darwin.read(fd, $0.baseAddress, $0.count) }
        guard n == bytes.count, lstat(file.path, &after) == 0,
              before.st_dev == after.st_dev, before.st_ino == after.st_ino,
              before.st_size == after.st_size,
              stamp.tv_sec == after.st_mtimespec.tv_sec,
              stamp.tv_nsec == after.st_mtimespec.tv_nsec,
              var text = String(bytes: bytes, encoding: .utf8) else { return nil }
        if text.first == "\u{feff}" { text.removeFirst() }
        var fields = [String: String]()
        for line in text.split(whereSeparator: \.isNewline) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty { continue }
            // Allow tab separators and Unicode joiners in artist/title text.
            guard let split = trimmed.firstIndex(of: ":"),
                  !trimmed.unicodeScalars.contains(where: {
                      ($0.properties.generalCategory == .control && $0 != "\t") ||
                      $0 == "\u{fffd}" || $0 == "\u{feff}"
                  }) else { return nil }
            let key = trimmed[..<split].trimmingCharacters(in: .whitespaces)
            guard ["Title", "Artist", "Album", "Time"].contains(key),
                  fields[key] == nil else { return nil }
            fields[key] = trimmed[trimmed.index(after: split)...].trimmingCharacters(in: .whitespaces)
        }
        guard let title = fields["Title"], !title.isEmpty, title != "N/A", let time = fields["Time"],
              let duration = seconds(time) else { return nil }
        func tag(_ key: String) -> String {
            guard let text = fields[key], text != "N/A" else { return "" }
            return text
        }
        return ["title": title, "artist": tag("Artist"), "album": tag("Album"),
                "duration": duration, "modified": modified * 1000]
    }

    private static func seconds(_ value: String) -> Double? {
        let parts = value.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2 || parts.count == 3 else { return nil }
        var total = 0.0
        for (index, part) in parts.enumerated() {
            guard part.utf8.allSatisfy({ (48...57).contains($0) }), let number = UInt(part),
                  index == 0 || (part.count == 2 && number < 60) else { return nil }
            total = total * 60 + Double(number)
        }
        return total > 0 ? total : nil
    }
}
