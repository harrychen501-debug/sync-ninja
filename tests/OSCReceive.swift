// Run bash test.sh from the repository root.
// Only loopback and a random high test port. Never touch the live receiver.
import Foundation
import Darwin

func padded(_ s: String) -> [UInt8] {
    var bytes=Array(s.utf8)+[0]
    while bytes.count%4 != 0 { bytes.append(0) }
    return bytes
}
func number(_ i:Int)->[UInt8] { withUnsafeBytes(of:Int32(i).bigEndian,Array.init) }
func packet(_ path:String,_ value:Int)->[UInt8] { padded("/djay/"+path)+padded(",i")+number(value) }
func name(_ s:String)->[UInt8] { padded("/djay/turntable1/song/title")+padded(",s")+padded(s) }
func bundle(_ messages:[[UInt8]])->[UInt8] {
    var data=padded("#bundle")+number(0)+number(1)
    for message in messages { data+=number(message.count);data+=message }
    return data
}
let port:UInt16 = .random(in:51000...64500)
let sender=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP)
precondition(sender>=0)
defer {Darwin.close(sender)}
var target=sockaddr_in()
target.sin_family=sa_family_t(AF_INET)
target.sin_len=UInt8(MemoryLayout<sockaddr_in>.size)
target.sin_addr=in_addr(s_addr:INADDR_LOOPBACK.bigEndian)
target.sin_port=port.bigEndian
func send(_ message:[UInt8]){
    let result=withUnsafePointer(to:&target) { ptr in
        ptr.withMemoryRebound(to:sockaddr.self,capacity:1){
            sendto(sender,message,message.count,0,$0,socklen_t(MemoryLayout<sockaddr_in>.size))
        }
    }
    precondition(result==message.count)
}
let receiver=OSCReceiver(), second=OSCReceiver()
let time="turntable1/playback/time",playing="turntable1/playback/playing"
let load="turntable1/song/loaded",meter="mixer/turntable1/meter"
let loop="turntable1/loop/active", title="turntable1/song/title"
var rows=[[Any]](), count=0, collision=false
func values<T>(_ key:String,_ t:T.Type)->[T] {
    rows.filter{$0[0] as? String=="/djay/"+key}.compactMap{$0[1] as? T}
}
func append(_ messages:[[Any]]){
    precondition(Thread.isMainThread && JSONSerialization.isValidJSONObject(messages))
    precondition(!messages.isEmpty && messages.count<=1024)
    rows+=messages;count+=1
}
func reject(_ msg:String){ fatalError(msg) }
func wait(_ seconds:Double = 0.125){RunLoop.main.run(until:Date(timeIntervalSinceNow:seconds))}
func clear(){rows=[];count=0}
receiver.start(port:port,onBatch:append,onError:reject)
second.start(port:port,onBatch:append,onError:{msg in
    precondition(Thread.isMainThread && msg.contains("already in use"));collision=true
})
precondition(collision)
send(bundle((0..<120).map{packet(time,$0)}));send(bundle((120..<240).map{packet(time,$0)}));wait()
precondition(values(time,Int.self)==Array(0..<240))
print("PASS synchronous conflict and intact ordered scratch burst on 127.0.0.1:\(port)")
clear()
// Stay out of the main run loop throughout the entire burst, emulating AppKit
// modal tracking. More than the receive buffer passes through during the wait.
let begin=DispatchTime.now().uptimeNanoseconds
send(bundle([name("First"),packet(playing,1)]))
for j in 0..<500{
    if j==200 {send(bundle([packet(playing,0),packet(load,0),name("Second"),packet(load,1),packet(playing,1)]))}
    if j==300 {send(bundle([packet(loop,1),packet(loop,0)]))}
    var data=[[UInt8]]()
    for n in 0..<18 {
        data.append(packet(time,j*18+n));data.append(packet(meter,-n))
    }
    send(bundle(data))
    usleep(1650)
}
usleep(80000)
precondition(count==0)
let elapsed=(DispatchTime.now().uptimeNanoseconds-begin)/1_000_000
wait()
precondition(count==1,"\(count) deliveries instead of one")
precondition(values(time,Int.self)==[8999],"dropped final time")
precondition(values(meter,Int.self)==[-17])
precondition(values(title,String.self)==["First","Second"])
precondition(values(load,Int.self)==[0,1])
precondition(values(playing,Int.self)==[1,0,1])
precondition(values(loop,Int.self)==[1,0])
print("PASS \(elapsed)ms of blocked main thread, 18,009 rows compacted to \(rows.count), preserved track load, playback, loop edges and latest time")
clear()
send(bundle([name("kept"),packet(playing,1),packet(time,1)]))
for group in 0..<16{
    send(bundle((0..<96).map{packet("aux/channel/"+String(group*96+$0),$0)}))
}
usleep(95000);wait()
precondition(count==1 && rows.count<=1024)
precondition(values(title,String.self)==["kept"])
precondition(values(playing,Int.self)==[1] && values(time,Int.self)==[1])
print("PASS one-shot track identity and position survived 1,536 other addresses")
clear()
send(packet(time,9000));wait()
wait(0.16)
send(packet(time,9001));wait()
precondition(values(time,Int.self)==[9000,9001])
print("PASS silence and resume without rebind")
clear()
for i in 0..<6{
    send(name("discard-\(i)"))
    usleep(45000)
    receiver.stop();receiver.stop()
    receiver.start(port:port,onBatch:append,onError:reject)
}
send(name("fresh"))
wait()
precondition(values(title,String.self)==["fresh"])
receiver.stop()
clear()
second.start(port:port,onBatch:{ batch in append(batch);second.stop() },onError:reject)
send(name("reuse"));wait()
precondition(values(title,String.self)==["reuse"])
receiver.start(port:port,onBatch:append,onError:reject)
send(name("again"));wait()
precondition(values(title,String.self)==["reuse","again"])
receiver.stop()
print("PASS repeated stop/start during delayed delivery, no stale sessions, stop inside callback and immediate reuse")
