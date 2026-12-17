import AppKit
import ScreenCaptureKit
import VideoToolbox
import Vision

/// The controller calls start only after the user explicitly enables time
/// recognition. No desktop, other windows, microphone or audio are included.
final class SeratoClock: NSObject, SCStreamDelegate, SCStreamOutput {
    private let identifier = "com.serato.seratodj"
    private let frames = DispatchQueue(label: "syncninja.serato.clock", qos: .userInitiated)
    private let labels = SeratoDeckLabels()
    private var stream: SCStream?
    private var generation = 0
    private var callback: (([String: Any]) -> Void)?

    func start(_ callback: @escaping ([String: Any]) -> Void) {
        stop()
        self.callback = callback
        let token = generation
        guard !NSRunningApplication.runningApplications(withBundleIdentifier: identifier).isEmpty
        else { finish("window"); return }
        guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()
        else { finish("permission"); return }
        SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { [weak self] content, error in
            DispatchQueue.main.async {
                guard let self, token == self.generation else { return }
                if let error { self.finish(self.reason(error)); return }
                let candidates = content?.windows.filter {
                    $0.owningApplication?.bundleIdentifier == self.identifier && $0.windowLayer == 0 &&
                    (($0.title ?? "").isEmpty || $0.title?.localizedCaseInsensitiveContains("Serato DJ Pro") == true) &&
                    $0.frame.width >= 720 && $0.frame.height >= 400 && $0.isOnScreen
                }
                guard let target = candidates?.max(by: {
                    $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height
                }) else { self.finish("window"); return }
                self.begin(target)
            }
        }
    }

    func stop() {
        generation &+= 1
        labels.reset()
        callback = nil
        if let old = stream {
            stream = nil
            try? old.removeStreamOutput(self, type: .screen)
            old.stopCapture { _ in }
        }
    }

    private func finish(_ status: String) {
        let notify = callback
        stop()
        notify?(["status": status, "readings": [], "latency": 0])
    }

    private func reason(_ error: Error) -> String {
        switch (error as NSError).code {
        case -3801, -3817: return "permission"
        case -3806, -3813, -3815, -3821: return "window"
        default: return "error"
        }
    }

    private func begin(_ window: SCWindow) {
        labels.reset(enabled:true)
        let config = SCStreamConfiguration()
        let scale = min(2, 2560 / max(window.frame.width, window.frame.height))
        config.width = Int(window.frame.width * scale)
        config.height = Int(window.frame.height * scale)
        config.minimumFrameInterval = CMTime(value: 1, timescale: 10)
        config.queueDepth = 3
        config.pixelFormat = kCVPixelFormatType_32BGRA
        config.showsCursor = false
        config.capturesAudio = false
        config.scalesToFit = true
        if #available(macOS 14.0, *) {
            config.ignoreShadowsSingleWindow = true
            config.ignoreGlobalClipSingleWindow = true
            config.preservesAspectRatio = false
        }
        if #available(macOS 14.2, *) { config.includeChildWindows = false }
        let filter = SCContentFilter(desktopIndependentWindow: window)
        let capture = SCStream(filter: filter, configuration: config, delegate: self)
        do {
            try capture.addStreamOutput(self, type: .screen, sampleHandlerQueue: frames)
        } catch { finish(reason(error)); return }
        stream = capture
        capture.startCapture { [weak self, weak capture] error in
            DispatchQueue.main.async {
                guard let self, let capture, self.stream === capture else { return }
                if let error { self.finish(self.reason(error)); return }
                self.callback?(["status":"reading", "readings":[], "latency":0])
            }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.stream === stream else { return }
            self.finish(self.reason(error))
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, sample.isValid,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false)
                as? [[SCStreamFrameInfo: Any]],
              let code = attachments.first?[.status] as? Int,
              let state = SCFrameStatus(rawValue: code), state != .idle else { return }
        let now = CMClockGetTime(CMClockGetHostTimeClock()).seconds
        let pts = sample.presentationTimeStamp.seconds
        let time = pts.isFinite && pts <= now && now - pts < 10 ? pts : now
        // Do not accumulate delayed results if Vision is busy starting up.
        guard now - time < 0.24 else { return }
        let observation: (readings:[[String: Any]], labels:[[String: Any]]?)
        do {
            observation = try autoreleasepool {
                guard state == .complete, let pixels = sample.imageBuffer else { return ([],nil) }
                var frame: CGImage?
                guard VTCreateCGImageFromCVPixelBuffer(pixels, options: nil, imageOut: &frame) == noErr,
                      let frame else { return ([],nil) }
                let readings = try SeratoTimers.read(frame)
                return (readings,self.labels.read(frame))
            }
        } catch {
            DispatchQueue.main.async { [weak self] in
                guard let self, self.stream === stream else { return }
                self.finish("error")
            }
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self, self.stream === stream else { return }
            let latency = max(0, CMClockGetTime(CMClockGetHostTimeClock()).seconds - time)
            guard latency < 0.5 else { return }
            var result: [String: Any] = ["status":"reading", "readings":observation.readings, "latency":latency]
            if let labels = observation.labels { result["labels"] = labels }
            self.callback?(result)
        }
    }
}

/// The clock recognizer sees only in-memory crops of the upper virtual decks.
enum SeratoTimers {
    struct Timer {
        let seconds: Double
        let negative: Bool
        let rect: CGRect
    }

    static func parse(_ text: String, rect: CGRect) -> Timer? {
        var s = text.filter { !$0.isWhitespace }
        let negative = s.first.map { "-−–—".contains($0) } ?? false
        if negative { s.removeFirst() }
        s = s.replacingOccurrences(of: ",", with: ".")
            .replacingOccurrences(of: "O", with: "0")
            .replacingOccurrences(of: "o", with: "0")
        // Whole-second durations in the browser, the OS time and the BPM
        // readout lack the elapsed timer's minutes:seconds.fractions form.
        let pieces = s.split(separator: ":", omittingEmptySubsequences: false)
        guard pieces.count == 2, (1...3).contains(pieces[0].count),
              pieces[0].allSatisfy(\.isNumber), let minutes = Int(pieces[0]) else { return nil }
        let parts = pieces[1].split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 2, parts[0].count == 2, (1...3).contains(parts[1].count),
              parts[0].allSatisfy(\.isNumber), parts[1].allSatisfy(\.isNumber),
              let seconds = Double(pieces[1]), seconds < 60 else { return nil }
        return Timer(seconds: Double(minutes * 60) + seconds, negative: negative, rect: rect)
    }

    static func reading(_ candidates: [Timer], deck: Int) -> [String: Any]? {
        let centered = candidates.filter { abs($0.rect.midX - 0.5) < 0.32 }
        let sorted = centered.sorted { $0.rect.midY > $1.rect.midY } // Vision origin is bottom left.
        var result = ["deck": deck] as [String: Any]
        var match: (Timer, Timer)?
        for top in sorted where !top.negative {
            for lower in sorted {
                let h = max(top.rect.height, lower.rect.height)
                let distance = top.rect.midY - lower.rect.midY
                guard distance > 0.67*h, distance < 4.6*h,
                      abs(top.rect.midX - lower.rect.midX) < max(top.rect.width,lower.rect.width)*0.35 else { continue }
                // Skip frames with multiple plausible pairs, e.g. a layout
                // change that moves a row of library durations into this crop.
                guard match == nil else { return nil }
                match = (top,lower)
            }
        }
        if let (elapsed, remaining) = match {
            result["elapsed"] = elapsed.seconds
            result["remaining"] = remaining.seconds
            return result
        }
        // An isolated candidate can only extend a verified clock. The caller
        // requires fresh pairs for initial sync and jumps, even on this path.
        guard sorted.count == 1, let timer = sorted.first,
              abs(timer.rect.midX - 0.5) < 0.28,
              abs(timer.rect.midY - 0.5) < 0.31 else { return nil }
        result[timer.negative ? "remaining" : "elapsed"] = timer.seconds
        return result
    }

    static func read(_ frame: CGImage) throws -> [[String: Any]] {
        let w = CGFloat(frame.width), h = CGFloat(frame.height)
        var readings: [[String: Any]] = []
        for (deck, x) in [CGFloat(0.302), 0.698].enumerated() {
            let crop = CGRect(x:w*(x-0.117), y:h*0.118, width:w*0.234, height:h*0.319).integral
            guard var image = frame.cropping(to: crop) else { continue }
            // Keep punctuation legible at non-Retina resolutions. The fast
            // recognizer avoids the cost of a document-scale language model.
            if image.width < 530 {
                let width = 600, height = min(1000, image.height * width / image.width)
                if let context = CGContext(data: nil, width: width, height: height,
                                           bitsPerComponent: 8, bytesPerRow: 0,
                                           space: CGColorSpaceCreateDeviceRGB(),
                                           bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) {
                    context.interpolationQuality = .high
                    context.draw(image, in: CGRect(x:0, y:0, width:width, height:height))
                    image = context.makeImage() ?? image
                }
            }
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .fast
            request.recognitionLanguages = ["en-US"]
            request.usesLanguageCorrection = false
            request.minimumTextHeight = 0.018
            try VNImageRequestHandler(cgImage:image).perform([request])
            var candidates: [Timer] = []
            for line in request.results ?? [] {
                for match in line.topCandidates(3) where match.confidence >= 0.18 {
                    if let timer = parse(match.string, rect:line.boundingBox) {
                        candidates.append(timer)
                        break
                    }
                }
            }
            if let values = reading(candidates, deck:deck) { readings.append(values) }
        }
        return readings
    }
}
