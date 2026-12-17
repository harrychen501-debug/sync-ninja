import Foundation
import ImageIO

/// Resolve a MusicBrainz release, then get the Cover Art Archive's small front
/// thumbnail for in-app display. No artwork or search history is saved to disk.
enum Artwork {
    static func lookup(title: String, artist: String, album: String, duration: Double,
                       completion: @escaping (String?) -> Void) {
        Task {
            let result = await Library.shared.image(title: title, artist: artist, album: album, duration: duration)
            await MainActor.run { completion(result) }
        }
    }

    private static func clean(_ s: String) -> String {
        s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    private static func key(_ s: String) -> String {
        let folded = s.folding(options: [.widthInsensitive, .diacriticInsensitive, .caseInsensitive],
                               locale: Locale(identifier: "en_US_POSIX"))
        let simple = folded.applyingTransform(StringTransform("Traditional-Simplified"), reverse: false) ?? folded
        return simple.components(separatedBy: CharacterSet.alphanumerics.inverted).joined()
    }
    private static func albumName(_ s: String) -> String {
        // MusicBrainz often spells Chinese calendar months with Arabic numerals.
        let months = ["一","二","三","四","五","六","七","八","九","十","十一","十二"]
        for i in months.indices.reversed() where s.hasPrefix(months[i] + "月") {
            return String(i+1) + s.dropFirst(months[i].count)
        }
        return s
    }
    private static func safe(_ s: String) -> Bool {
        s.utf8.count <= 480 && !s.contains("://") && !s.hasPrefix("/") &&
        !s.hasPrefix("~/") && !s.contains("\\") && !s.contains("@") &&
        s.rangeOfCharacter(from: .controlCharacters) == nil
    }
    private struct Query: Hashable {
        let title, artist, album: String
        let duration: Double
    }
    private struct Match: Decodable {
        let artist_credit_name, recording_name, release_name, release_mbid, recording_mbid: String?
    }
    private struct Recording: Decodable {
        let title, id: String
        let length: Double?
        let video: Bool?
    }
    private struct CatalogRecording: Decodable {
        let recording_mbid: String
        let recording_name, artist_credit_name: String
        let length: Double?
    }
    private actor Library {
        static let shared = Library()
        private let session: URLSession
        private var pending: [Query: Task<String?, Never>] = [:]
        private var recent: [Query: (expires: TimeInterval, value: String?)] = [:]
        private var nextRequest: [String: TimeInterval] = [:]
        private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
        private init() {
            let config = URLSessionConfiguration.ephemeral
            config.timeoutIntervalForRequest = 5
            config.timeoutIntervalForResource = 8
            config.httpShouldSetCookies = false
            config.httpCookieStorage = nil
            config.urlCredentialStorage = nil
            config.urlCache = nil
            config.httpMaximumConnectionsPerHost = 2
            session = URLSession(configuration: config, delegate: Redirects(), delegateQueue: nil)
        }

        func image(title: String, artist: String, album: String, duration: Double) async -> String? {
            let q = Query(title: clean(title), artist: clean(artist), album: albumName(clean(album)),
                          duration: duration.isFinite && duration > 0 ? duration.rounded() : 0)
            guard [q.title,q.artist,q.album].allSatisfy(safe), !key(q.title).isEmpty,
                  !key(q.artist).isEmpty, !q.album.isEmpty || q.duration > 0 else { return nil }
            if let saved = recent[q], saved.expires > now { return saved.value }
            if let same = pending[q] { return await same.value }
            guard pending.count < 5 else { return nil }

            let task = Task { await self.resolve(q) }
            pending[q] = task
            let value = await task.value
            pending[q] = nil
            recent = recent.filter { $0.value.expires > now }
            if recent.count >= 24, let oldest = recent.min(by: { $0.value.expires < $1.value.expires }) {
                recent[oldest.key] = nil
            }
            recent[q] = (now + (value == nil ? 30 : 1200), value)
            return value
        }

        private func resolve(_ q: Query) async -> String? {
            let lookup = q.album.isEmpty ? "acr-lookup" : "acrr-lookup"
            var parts = URLComponents(string: "https://labs.api.listenbrainz.org/\(lookup)/json")
            var params = [URLQueryItem(name: "artist_credit_name", value: q.artist),
                          URLQueryItem(name: "recording_name", value: q.title)]
            if !q.album.isEmpty { params.append(URLQueryItem(name: "release_name", value: q.album)) }
            parts?.queryItems = params
            let encoded = parts?.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
            parts?.percentEncodedQuery = encoded

            // Reject fuzzy or alternate versions. Preserve words like Remix/Live.
            guard let url = parts?.url, let info = await fetch(url, limit: 96_000),
                  let rows = try? JSONDecoder().decode([Match].self, from: info),
                  let match = rows.first(where: {
                      key($0.artist_credit_name ?? "") == key(q.artist) &&
                      key($0.recording_name ?? "") == key(q.title) &&
                      (q.album.isEmpty || key(albumName($0.release_name ?? "")) == key(q.album))
                  }),
                  let release = match.release_mbid, UUID(uuidString: release) != nil,
                  let recording = match.recording_mbid, UUID(uuidString: recording) != nil
            else { return nil }

            if q.duration > 0 {
                guard let length = await recordingLength(recording, q),
                      length > 0, abs(length / 1000 - q.duration) <= 4 else { return nil }
            }
            guard let art = URL(string: "https://coverartarchive.org/release/\(release)/front-250"),
                  let jpeg = await fetch(art, limit: 280_000),
                  let src = CGImageSourceCreateWithData(jpeg as CFData, nil),
                  CGImageSourceGetType(src) as String? == "public.jpeg",
                  let attrs = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString:Any],
                  let w = attrs[kCGImagePropertyPixelWidth] as? Int,
                  let h = attrs[kCGImagePropertyPixelHeight] as? Int,
                  (16...512).contains(w), (16...512).contains(h),
                  CGImageSourceGetStatusAtIndex(src, 0) == .statusComplete else { return nil }
            return "data:image/jpeg;base64," + jpeg.base64EncodedString()
        }

        private func recordingLength(_ id: String, _ q: Query) async -> Double? {
            guard let endpoint = URL(string: "https://musicbrainz.org/ws/2/recording/\(id)?fmt=json") else { return nil }
            if let data = await fetch(endpoint, limit: 64_000) {
                guard let rec = try? JSONDecoder().decode(Recording.self, from: data),
                      rec.id == id, rec.video != true, key(rec.title) == key(q.title) else { return nil }
                return rec.length
            }
            // The MusicBrainz API can be temporarily overloaded. Check the same
            // recording ID in the Labs data set without submitting a new search.
            guard let mirror = URL(string: "https://labs.api.listenbrainz.org/recording-mbid-lookup/json?recording_mbid=\(id)"),
                  let data = await fetch(mirror, limit: 96_000),
                  let rec = (try? JSONDecoder().decode([CatalogRecording].self, from: data))?.first,
                  rec.recording_mbid == id, key(rec.recording_name) == key(q.title),
                  key(rec.artist_credit_name) == key(q.artist) else { return nil }
            return rec.length
        }

        // A separate conservative one-query-per-second budget per API, shared by
        // all decks. A burst from a controller cannot enqueue an unbounded backlog.
        private func fetch(_ url: URL, limit: Int) async -> Data? {
            guard let host = url.host else { return nil }
            let deadline = now + 5.5
            while let ready = nextRequest[host], ready > now {
                guard ready <= deadline else { return nil }
                try? await Task.sleep(nanoseconds: UInt64(max(0.02, ready - now) * 1e9))
                if Task.isCancelled { return nil }
            }
            nextRequest[host] = now + 1.10
            var req = URLRequest(url: url)
            req.setValue("SyncNinja/1.0 (macOS)", forHTTPHeaderField: "User-Agent")
            let mime = host == "coverartarchive.org" ? "image/jpeg" : "application/json"
            req.setValue(mime, forHTTPHeaderField: "Accept")
            do {
                let (stream, reply) = try await session.bytes(for: req)
                defer { stream.task.cancel() }
                guard let http = reply as? HTTPURLResponse else { return nil }
                if http.statusCode == 429 || http.statusCode == 503 {
                    let wait = Double(http.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 30
                    nextRequest[host] = now + max(1.1,wait)
                    return nil
                }
                guard http.statusCode == 200, http.expectedContentLength <= limit, http.mimeType == mime else { return nil }
                var data = Data()
                for try await byte in stream {
                    guard data.count < limit else { return nil }
                    data.append(byte)
                }
                return data
            } catch { return nil }
        }
    }

    // CAA serves thumbnails via HTTPS redirects to Internet Archive storage.
    // Metadata requests bearing track names must never be redirected elsewhere.
    private final class Redirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            guard task.originalRequest?.url?.host == "coverartarchive.org",
                  let url = request.url, url.scheme == "https", url.user == nil, url.port == nil,
                  let host = url.host, host == "coverartarchive.org" || host == "archive.org" || host.hasSuffix(".archive.org")
            else { completionHandler(nil); return }
            completionHandler(request)
        }
    }
}
