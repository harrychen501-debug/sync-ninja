import Foundation

/// One pass through decoded PCM. Keep the original overview bins for the waveform,
/// plus a 5 ms grid for lighting. All channels are measured before summing power.
struct RhythmAnalysis {
    private struct Filter {
        var l1: Float = 0, l2: Float = 0, previous: Float = 0
        var h1: Float = 0, h2: Float = 0, body: Float = 0
    }
    private struct Bin {
        var full: Float = 0, low: Float = 0, mid: Float = 0, high: Float = 0
    }
    private var filters: [Filter]
    private var bins: [Bin] = []
    private let rate: Double, lp: Float, hp: Float, mp: Float
    private var frame = 0

    init(rate: Double, channels: Int, length: Int64) {
        self.rate=rate
        lp=Float(1-exp(-2*Double.pi*145/rate))
        mp=Float(1-exp(-2*Double.pi*1900/rate))
        hp=Float(1/(1+tan(Double.pi*min(4900/rate,0.36))))
        filters=Array(repeating:Filter(),count:channels)
        bins.reserveCapacity(Int(ceil(Double(length)*200/rate)))
    }

    mutating func consume(_ data: UnsafePointer<UnsafeMutablePointer<Float>>, count: Int) -> (Float,Float,Float) {
        var total: Float=0, bass: Float=0, top: Float=0
        let pole=2*hp-1
        var start=0
        while start<count {
            // Round absolute sample positions, never a repeated hop length.
            // At 44.1 kHz a hop alternates between 220 and 221 frames.
            let boundary=Int((Double(bins.count+1)*rate/200).rounded())-frame
            let end=min(count,max(start+1,boundary))
            var s=Bin()
            for c in filters.indices {
                let channel=data[c]
                var f=filters[c]
                for j in start..<end {
                    let input=channel[j]
                    let x=input.isFinite ? min(4,max(-4,input)):0
                    f.l1 += lp*(x-f.l1)
                    f.l2 += lp*(f.l1-f.l2)
                    let diff=x-f.previous
                    let high=hp*diff+pole*f.h1
                    f.h2=hp*(high-f.h1)+pole*f.h2
                    f.h1=high
                    f.body += mp*(x-2*f.l1+f.l2-f.body)
                    f.previous=x
                    top += diff*diff
                    s.full += x*x
                    s.low += f.l2*f.l2
                    s.mid += f.body*f.body
                    s.high += f.h2*f.h2
                }
                filters[c]=f
            }
            total += s.full
            bass += s.low
            let k=1/Float(filters.count*(end-start))
            bins.append(Bin(full:s.full*k,low:s.low*k,mid:s.mid*k,high:s.high*k))
            start=end
        }
        frame += count
        let k=1/Float(filters.count*count)
        return (total*k,bass*k,top*k)
    }

    // Bytes per hop: kick, high onset, mid attack, sub sustain, level, low
    // share, little-endian absolute low RMS. Bridge once, never per frame.
    // RMS remains absolute for comparing two decks of different loudness.
    func packed() -> String {
        guard !bins.isEmpty else {return ""}
        let n=bins.count
        var events=[Bin](repeating:Bin(),count:n)
        var history=Bin(), previous=Bin(), floor=Bin(), peak=Bin()
        var sustain=[Float](repeating:0,count:n), maxSub:Float=0
        var power:Double=0, band:Double=0
        for i in bins.indices {
            let b=bins[i]
            // Integrate 40 ms of bass, updated every 5 ms. Keep the slower
            // fundamental from relaunching the lights on each half-cycle.
            let tail=i>=8 ? bins[i-8]:Bin()
            power=max(0,power+Double(b.full)-Double(tail.full))
            band=max(0,band+Double(b.low)-Double(tail.low))
            let rms=Float(sqrt(power/Double(min(i+1,8))))
            let sub=Float(sqrt(band/Double(min(i+1,8))))
            let level=sqrt(b.full)
            let high=level>0.0001 ? max(0,sqrt(b.high)-0.025*level):0
            let mid=level>0.0001 ? max(0,sqrt(b.mid)-0.27*level-0.30*high-0.15*sqrt(b.low)):0
            let rise=max(0,sub-previous.low)
            // An attack must rise above its local context. The low peak
            // detector uses the fast edge, not the sustained 808 envelope.
            let bass=max(0,rise-0.105*sub-0.022*floor.low)
            let hi=max(0,high-max(previous.high*1.12,history.high*0.67)-0.20*floor.high)
            let body=max(0,mid-max(previous.mid*1.20,history.mid*0.77)-0.23*floor.mid)
            events[i]=Bin(full:rms,low:bass,mid:body,high:hi)
            peak.full=max(peak.full,rms)
            peak.low=max(peak.low,bass)
            peak.high=max(peak.high,hi)
            peak.mid=max(peak.mid,body)
            maxSub=max(maxSub,sub)
            sustain[i]=sub
            floor.low += 0.065*(sub-floor.low)
            floor.high += 0.065*(high-floor.high)
            floor.mid += 0.065*(mid-floor.mid)
            history.high=max(high,history.high*0.78)
            history.mid=max(mid,history.mid*0.82)
            previous=Bin(full:rms,low:sub,mid:mid,high:high)
        }
        func byte(_ value: Float) -> UInt8 { UInt8((min(1,max(0,value))*255).rounded()) }
        let kickRef=max(0.003,peak.full*0.048,peak.low*0.41)
        let topRef=max(0.0006,peak.full*0.020,peak.high*0.42)
        let bodyRef=max(0.002,peak.full*0.09,peak.mid*0.49)
        let subRef=max(0.003,peak.full*0.24,maxSub*0.85)
        let levelRef=max(0.002,peak.full*0.81)
        var bytes=[UInt8](repeating:0,count:n*8)
        var rising=false
        for i in bins.indices {
            let cur=events[i], prev=i>0 ? events[i-1]:Bin(), next=i+1<n ? events[i+1]:Bin()
            let offset=i*8
            // Only emit a rising peak once. Compensate for the low-pass delay.
            // Multiple slope maxima inside one uninterrupted rise are a
            // single kick. Re-arm on the waveform itself, never on a timer.
            if i>0 && sustain[i]<=sustain[i-1] {rising=false}
            if !rising && cur.low>prev.low && cur.low>=next.low && cur.low>kickRef*0.12 {
                rising=true
                let index=max(0,i-1)*8
                bytes[index]=max(bytes[index],byte(cur.low/kickRef))
            }
            if cur.high>prev.high && cur.high>=next.high && cur.high>topRef*0.10 {
                bytes[offset+1]=byte(cur.high/topRef)
            }
            if cur.mid>prev.mid && cur.mid>=next.mid && cur.mid>bodyRef*0.22 {
                bytes[offset+2]=byte(cur.mid/bodyRef)
            }
            let low=sustain[i]
            bytes[offset+3]=byte(low/subRef)
            bytes[offset+4]=byte(cur.full/levelRef)
            bytes[offset+5]=cur.full>0.0001 ? byte(low/cur.full):0
            let absolute=Int((min(1,low)*65535).rounded())
            bytes[offset+6]=UInt8(truncatingIfNeeded:absolute)
            bytes[offset+7]=UInt8(absolute>>8)
        }
        return Data(bytes).base64EncodedString()
    }
}
