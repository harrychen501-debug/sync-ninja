// Exercise the actual bundled Core ML weights without playing or uploading audio.
import AVFoundation
import Foundation

let bundle = URL(fileURLWithPath: CommandLine.arguments[1])
let url = bundle.appendingPathComponent("Contents/Resources/VocalMask.mlmodel")
let scratch = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: scratch, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: scratch) }

func fixture(_ name: String, rate: Double, gain: Float, speech: [Float]) throws -> URL {
    let url = scratch.appendingPathComponent(name + ".wav")
    let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 2)!
    var settings = format.settings
    settings[AVLinearPCMIsNonInterleaved] = false
    let file = try AVAudioFile(forWriting: url, settings: settings)
    let length = AVAudioFrameCount(rate*12)
    let block = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: length)!
    block.frameLength = length
    let raw = block.floatChannelData!
    for i in 0..<Int(length) {
        let t = Double(i)/rate
        let bass = Float(sin(2 * Double.pi * 82 * t) * 0.17)
        let bed = bass + Float(sin(2 * Double.pi * 233 * t) * 0.06)
        let voice = speech[Int(t*44100) % speech.count] * gain
        raw[0][i] = voice + bed
        raw[1][i] = voice + bed * 0.9
    }
    try file.write(from: block)
    return url
}

let model = try VocalExtractor(modelURL: url)
let clean = try fixture("instrumental", rate: 44100, gain: 0, speech: [0])
let bed = try model.analyze(clean, block: 0)
let tail = try model.analyze(clean, block: 1)
precondition(bed.rms.count == 384 && tail.rms.count == 133)
precondition(bed.share.allSatisfy { $0.isFinite && (0...1).contains($0) })
precondition((try? model.analyze(clean, block: 2)) == nil)
precondition((try? model.analyze(clean, block: -1)) == nil)
func mean(_ block: VocalBlock) -> Float { block.rms.reduce(0,+) / Float(block.rms.count) }
print("PASS Core ML model, stereo block, tail and EOF")

// A system voice may be absent on a headless builder. Always run the model and
// service checks. When Samantha is installed, also verify relative vocal level.
let speechURL = scratch.appendingPathComponent("speech.wav")
let process = Process()
process.executableURL = URL(fileURLWithPath: "/usr/bin/say")
process.arguments = ["-o", speechURL.path, "--file-format=WAVE", "--data-format=LEI16@44100",
                     "-v", "Samantha", "Put your hands up. Can you feel the music? Sing it with me right now. Let me hear you one more time."]
try process.run()
process.waitUntilExit()
if process.terminationStatus == 0, let speech = try? AVAudioFile(forReading: speechURL),
   speech.length > 0, let buffer = AVAudioPCMBuffer(pcmFormat: speech.processingFormat, frameCapacity: AVAudioFrameCount(speech.length)) {
    try speech.read(into: buffer)
    let samples = Array(UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength)))
    let soft = try fixture("soft", rate: 44100, gain: 0.15, speech: samples)
    let strong = try fixture("strong", rate: 44100, gain: 0.65, speech: samples)
    let alternate = try fixture("alternate", rate: 48000, gain: 0.65, speech: samples)
    let quiet = try mean(model.analyze(soft, block: 0))
    let loud = try mean(model.analyze(strong, block: 0))
    let converted = try mean(model.analyze(alternate, block: 0))
    precondition(loud > quiet*2 && quiet > mean(bed) && abs(loud - converted) < loud*0.15)
    print("PASS voice over music, 44.1 and 48 kHz", mean(bed), quiet, loud, converted)
} else {
    print("SKIP optional speech comparison, system voice unavailable")
}

var received: [Int] = []
let worker = VocalAnalysis(modelURL: url) { item in
    precondition((item["share"] as? [Float])?.count == 384)
    received.append(item["token"] as! Int)
}
worker.register(1, url: clean, fingerprint: "old")
worker.update([["token":1,"block":0]])
worker.reset()
worker.register(2, url: clean, fingerprint: "new")
worker.update([["token":2,"block":0]])
let deadline = Date().addingTimeInterval(50)
while received.isEmpty && Date() < deadline {
    RunLoop.current.run(until: Date().addingTimeInterval(0.05))
}
precondition(received == [2])
print("PASS controller reload discards late audio analysis")
