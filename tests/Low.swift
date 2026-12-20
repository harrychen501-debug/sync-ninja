// Compiled and run privately by Low.cjs. No audio playback or library scan.
// Two real WAV files at different sample rates with matching time windows.
import AVFoundation
import Foundation

@main enum Low {
    static func tone(_ deck:Int, at file:URL) throws {
        let rate = deck == 0 ? 44100 : 48000
        let format = AVAudioFormat(standardFormatWithSampleRate:Double(rate),channels:AVAudioChannelCount(deck+1))!
        var settings=format.settings;settings[AVLinearPCMIsNonInterleaved]=false
        let audio = try AVAudioFile(forWriting:file,settings:settings)
        let samples = AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(rate))!
        samples.frameLength=samples.frameCapacity
        let channels=samples.floatChannelData!
        let hz = deck == 0 ? [60,60,5400,5400,60,5400,0,60] : [5400,5400,60,60,60,5400,0,60]
        for (second,frequency) in hz.enumerated() {
            let gain:Double = second==7 && deck==1 ? 0.08 : 0.64
            for i in 0..<rate {
                let value=Float(gain*sin(2 * Double.pi * Double(frequency) * Double(i) / Double(rate)))
                channels[0][i]=value
                if deck==1 {channels[1][i] = -value}
            }
            try audio.write(from:samples)
        }
    }
    static func main() async throws {
        let fm=FileManager.default
        let dir=URL(fileURLWithPath:fm.currentDirectoryPath).appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at:dir,withIntermediateDirectories:false)
        defer {try? fm.removeItem(at:dir)}
        let src=LocalMedia()
        var data=[[String:Any]]()
        for i in 0..<2 {
            let file=dir.appendingPathComponent(i==0 ? "A.wav" : "B.wav")
            try tone(i,at:file)
            let result:[String:Any]=await withCheckedContinuation { cont in
                src.lookup(title:file.lastPathComponent,artist:"",duration:8,folder:dir,file:file){ update in
                    if update["done"] as? Bool==true { cont.resume(returning:update) }
                }
            }
            precondition(result["found"] as? Bool==true)
            let fine=Data(base64Encoded:result["rhythm"] as? String ?? "")!
            precondition(fine.count==8*200*8)
            let at=(i==0 ? 100:500)*8
            precondition(fine[at+5]>204 && fine[at+7]>80,"wrong 5 ms bass data")
            for key in ["lowShare","wave","attack","bass"] {
                let values=result[key] as! [Float]
                precondition(values.count==200 && values.allSatisfy{$0.isFinite && $0>=0 && $0<=1})
            }
            data.append(result)
        }
        FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:data))
    }
}
