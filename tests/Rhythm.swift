// Synthetic PCM only. Test the same sample loop used by LocalMedia, without playback.
import AVFoundation
import Foundation

func analyze(_ frequency:Int, seconds:Int=4, source:(Double)->Float)->[UInt8] {
    let rate=Double(frequency)
    let format=AVAudioFormat(standardFormatWithSampleRate:rate,channels:2)!
    let buffer=AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(ceil(rate/25)))!
    let data=buffer.floatChannelData!
    var analyzer=RhythmAnalysis(rate:rate,channels:2,length:Int64(frequency*seconds))
    var frame=0
    for bin in 0..<(25*seconds) {
        let end=Int((Double(bin+1)*rate/25).rounded())
        for i in 0..<(end-frame){
            let x=source(Double(frame+i)/rate)
            data[0][i]=x
            data[1][i] = -x
        }
        _=analyzer.consume(data,count:end-frame)
        frame=end
    }
    let bytes=Array(Data(base64Encoded:analyzer.packed())!)
    precondition(bytes.count==seconds*200*8)
    return bytes
}

func peaks(_ bytes:[UInt8],_ channel:Int, cut:Int=0)->[Int] {
    stride(from:channel,to:bytes.count,by:8).compactMap{Int(bytes[$0])>cut ? $0/8*5:nil}
}

func runDrums(_ rate:Int) {
    let kick=[0.25,0.74,1.50,2.25,3.55]
    let beat=60.0/140.0
    var roll=(0..<24).map{0.3+Double($0)*beat/8}
    roll += (0..<9).map{2.2+Double($0)*beat/6}
    let claps=[1.97,3.10]
    var nextK=0,nextH=0,nextC=0
    let bytes=analyze(rate){ t in
        if nextK<kick.count-1 && t>=kick[nextK+1]{nextK+=1}
        if nextH<roll.count-1 && t>=roll[nextH+1]{nextH+=1}
        if nextC<claps.count-1 && t>=claps[nextC+1]{nextC+=1}
        let bass=t-kick[nextK], hat=t-roll[nextH], clap=t-claps[nextC]
        let x=bass>=0 ? 0.73*sin(2*Double.pi*56*bass)*exp(-11*bass):0
        let y=hat>=0 ? 0.19*sin(2*Double.pi*9000*hat)*exp(-163*hat):0
        let z=clap>=0 ? 0.32*sin(2*Double.pi*940*clap)*exp(-46*clap):0
        return Float(x+y+z)
    }
    let lows=peaks(bytes,0), highs=peaks(bytes,1), bodies=peaks(bytes,2)
    func exact(_ arrivals:[Int],_ scheduled:[Double]) {
        precondition(arrivals.count==scheduled.count,"unexpected onset count \(arrivals)")
        for (actual,target) in zip(arrivals,scheduled) {
            precondition(abs(Double(actual)-target*1000)<=5.01,"onset error at \(actual) ms")
        }
    }
    exact(lows,kick)
    exact(highs,roll)
    exact(bodies,claps)
    for hz in [31,40,50,60,80,110] {
        let hold=analyze(rate,seconds:2){ t in
            return t>=0.2 && t<1.75 ? Float(0.7*sin(2*Double.pi*Double(hz)*(t-0.2))):0
        }
        exact(peaks(hold,0),[0.2])
        precondition(peaks(hold,1).isEmpty && peaks(hold,2).isEmpty)
        let at=200*8
        precondition(hold[at+3]>160 && hold[at+4]>130 && hold[at+5]>125)
        precondition(hold[at+6]>0 || hold[at+7]>0)
    }
    let silence=analyze(rate,seconds:1){_ in 0}
    precondition(silence.allSatisfy{$0==0})
    print("PASS \(rate) Hz stereo · 5 kicks, 33 hats, 2 mid attacks within 5 ms, 6 bass sustains and silence")
}
for rate in [44100,48000,96000] {runDrums(rate)}
