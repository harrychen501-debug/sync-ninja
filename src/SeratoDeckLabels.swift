import Foundation
import CoreGraphics
import Vision

/// Only a changed title strip goes through Vision. All text recognition runs
/// off the clock queue, and never retains a full ScreenCaptureKit frame.
final class SeratoDeckLabels {
    private typealias Track = [String: Any]
    private struct Result {
        let key: Int
        let track: Track?
    }
    private let analysis = DispatchQueue(label:"syncninja.serato.headers", qos:.utility)
    private let lock = NSLock()
    private var generation = 0, enabled = true
    private var cache = [Int:Result]()
    private var pending = [Int:(image:CGImage, key:Int)]()
    private var active: VNRecognizeTextRequest?
    private var nextScan: TimeInterval = 0

    func reset(enabled: Bool = false) {
        let cancel = lock.withLock { () -> VNRecognizeTextRequest? in
            generation &+= 1
            self.enabled = enabled
            nextScan = 0
            cache.removeAll()
            pending.removeAll()
            defer { active = nil }
            return active
        }
        cancel?.cancel()
    }

    func read(_ frame: CGImage) -> [[String:Any]]? {
        let now = ProcessInfo.processInfo.systemUptime
        let revision = lock.withLock { () -> Int? in
            guard enabled, now >= nextScan else { return nil }
            nextScan = now + 0.75
            return generation
        }
        guard let revision else { return nil }
        let w = CGFloat(frame.width), h = CGFloat(frame.height)
        var tracks = [[String:Any]]()
        // Include both vertical header positions (windowed and full screen),
        // leaving the playlist, clocks and system menu outside the OCR input.
        for (deck,left) in [CGFloat(0.010),0.575].enumerated() {
            let rect = CGRect(x:left*w,y:h*0.029,width:w*0.355,height:min(w*0.112,h*0.157)).integral
            guard let strip = frame.cropping(to:rect),
                  let (image,key) = Self.prepare(strip,deck:deck) else { continue }
            let saved = lock.withLock { cache[deck] }
            if let saved, saved.key == key {
                if let track = saved.track { tracks.append(track) }
                continue
            }
            let scheduled = lock.withLock {
                guard revision == generation else { return false }
                cache[deck] = Result(key:key,track:nil)
                let queued = pending[deck] != nil
                pending[deck] = (image,key)
                return !queued
            }
            if scheduled {
                analysis.async { [weak self] in self?.recognize(deck:deck,revision:revision) }
            }
        }
        return lock.withLock { revision == generation ? tracks : nil }
    }

    private func recognize(deck: Int, revision: Int) {
        let job = lock.withLock { () -> (image:CGImage,key:Int)? in
            guard generation == revision, let item = pending.removeValue(forKey:deck) else { return nil }
            return item
        }
        guard let job else { return }
        // Prefer the bilingual model. If it cannot locate the duration
        // or this system does not support it, retry with the Latin model.
        for accurate in [true,false] {
            let request = VNRecognizeTextRequest()
            guard lock.withLock({
                guard generation == revision, cache[deck]?.key == job.key else { return false }
                active = request
                return true
            }) else { return }
            let result = try? Self.extract(job.image,deck:deck,request:request,accurate:accurate)
            lock.withLock {
                guard generation == revision else { return }
                active = nil
                guard cache[deck]?.key == job.key, let result else { return }
                cache[deck] = Result(key:job.key,track:result)
            }
            if result != nil { break }
        }
    }

    private static func prepare(_ strip: CGImage, deck: Int) -> (CGImage, Int)? {
        let w = strip.width < 810 ? 950 : strip.width, h = strip.height*w/strip.width
        guard let context = CGContext(data:nil,width:w,height:h,bitsPerComponent:8,
                                      bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        context.interpolationQuality = .high
        context.draw(strip,in:CGRect(x:0,y:0,width:w,height:h))
        guard let pixels = context.data, let image = context.makeImage() else { return nil }
        // Exclude changing level meters, toolbar and waveform from the key.
        var hash = Hasher()
        hash.combine(w)
        hash.combine(h)
        let start = w * (deck == 0 ? 6 : 11) / 100
        for y in (h/9)..<(h*2/3) {
            let row = pixels.advanced(by: y*context.bytesPerRow + start*4)
            hash.combine(bytes:UnsafeRawBufferPointer(start:row,count:w*81/100*4))
        }
        return (image,hash.finalize())
    }

    private struct Line {
        let text: String
        let box: CGRect
    }

    private static func extract(_ image: CGImage, deck: Int, request: VNRecognizeTextRequest,
                                accurate: Bool) throws -> Track? {
        request.recognitionLevel = accurate ? .accurate : .fast
        if accurate { request.revision = VNRecognizeTextRequestRevision2 }
        request.recognitionLanguages = accurate ? ["zh-Hans","en-US"] : ["en-US"]
        request.usesLanguageCorrection = false
        request.minimumTextHeight = 0.035
        try VNImageRequestHandler(cgImage:image).perform([request])
        var anchors = [(CGRect,Double)](), lines = [Line]()
        for observation in request.results ?? [] {
            guard let top = observation.topCandidates(1).first, top.confidence >= 0.2 else { continue }
            let text = top.string.trimmingCharacters(in:.whitespacesAndNewlines)
            let box = observation.boundingBox
            // Serato right-aligns the duration at the end of the artist row.
            // A lone BPM, clock or unanchored title cannot create a track.
            if box.midX > 0.59, box.midX < 0.97, box.width < 0.25,
               let duration = duration(text) {
                anchors.append((box,duration))
            } else if !text.isEmpty {
                lines.append(Line(text:text,box:box))
            }
        }
        guard anchors.count == 1, let (anchor,seconds) = anchors.first else { return nil }
        let lineHeight = anchor.height
        let aspect = CGFloat(image.width) / CGFloat(image.height)
        // Vision's origin is at the bottom. Titles sit immediately above
        // the artist and duration, never below or in an adjacent deck.
        func row(title: Bool) -> String {
            let matches = lines.filter { item in
                let dy = (item.box.midY-anchor.midY)/lineHeight
                let right = title ? anchor.maxX + 0.03 : anchor.minX
                return item.box.maxX < right && (title ? (0.8...3.5).contains(dy) : abs(dy)<0.65)
            }.sorted { $0.box.minX < $1.box.minX }
            guard let first = matches.first, first.box.minX < 0.22 else { return "" }
            var content = first.text, end = first.box.maxX
            for line in matches.dropFirst() {
                if (line.box.minX - end) * aspect > 2.3 * lineHeight { break }
                content += " " + line.text
                end = line.box.maxX
            }
            return String(content.prefix(240))
        }
        let title = row(title:true)
        guard title.contains(where:{ $0.isLetter || $0.isNumber }), duration(title) == nil else { return nil }
        return ["deck":deck,"title":title,"artist":row(title:false),"duration":seconds]
    }

    private static func duration(_ text: String) -> Double? {
        let digits = text.filter { !$0.isWhitespace }
            .replacingOccurrences(of:"O",with:"0").replacingOccurrences(of:",",with:".")
        let pieces = digits.split(separator:":",omittingEmptySubsequences:false)
        guard pieces.count == 2, (1...3).contains(pieces[0].count), pieces[0].allSatisfy(\.isNumber),
              let minutes = Int(pieces[0]), let seconds = Double(pieces[1]), seconds < 60 else { return nil }
        let tail = pieces[1].split(separator:".",omittingEmptySubsequences:false)
        guard tail.count==2, tail[0].count==2, tail[1].count==2,
              tail[0].allSatisfy(\.isNumber), tail[1].allSatisfy(\.isNumber) else { return nil }
        let value = Double(minutes*60)+seconds
        return value > 0 ? value : nil
    }
}
