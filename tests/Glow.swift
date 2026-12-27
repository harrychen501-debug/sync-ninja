// No Bluetooth manager is constructed here. Exercise wire frames, queue
// semantics and stale web commands without knowing any device identifier.
import Foundation

func encoded(_ packet: Data) -> String {
    precondition(P06C.crc(packet) == 0 && Int(packet[2]) == packet.count-2)
    return packet.map{String(format:"%02x",$0)}.joined()
}
precondition(encoded(P06C.music) == "a01206a005022283")
precondition(encoded(P06C.brightness(30)) == "a003181e0102030405060708090a0b0c0d0e0f101112131441f3")
let red = LampColor(255,0,0)
precondition(encoded(P06C.color(red)!) == "a0041aff00000102030405060708090a0b0c0d0e0f1011121314db95")
precondition(P06C.color(red,zones:[]) == nil)
for invalid: [UInt8] in [[21],[0],[1,1],[0,20],[255],[5,11,43]] {
    precondition(P06C.color(red,zones:invalid) == nil)
}
let sample = Array(repeating:"#ff0000",count:20)
func target(_ pixels: [String], gain:Int=35) -> GlowTarget {
    GlowTarget.parse(["mode":"zones","gain":gain,"pixels":pixels])!
}
let solid = target(sample)
let music = GlowTarget.parse(["mode":"music","gain":35])!
precondition(music.frames(after:solid) == [P06C.brightness(35),P06C.music])
precondition(GlowTarget.off.frames(after:music) == [P06C.power(false)])
precondition(solid.frames(after:music) == [P06C.solid,P06C.brightness(35),P06C.color(red)!])
precondition(solid.frames(after:solid).isEmpty)
precondition(target(sample,gain:67).frames(after:solid) == [P06C.brightness(67)])
for i in 0..<20 {
    var pixels = sample
    pixels[i] = "#abc123"
    let delta = target(pixels).frames(after:solid)
    precondition(delta.count == 1 && delta[0].count == 9 && delta[0][6] == i+1)
    _ = encoded(delta[0])
}
for input: Any in [0,-1,0.9,40.8,101,true,NSNull(),"20"] {
    precondition(GlowTarget.parse(["mode":"zones","pixels":sample,"gain":input]) == nil)
}
let five = (0..<20).map{"#ff300"+String($0%5)}
for pixels in [[],Array(sample.dropFirst()),sample+["#ff0000"],five,Array(repeating:"#+12345",count:20)] {
    precondition(GlowTarget.parse(["mode":"zones","pixels":pixels,"gain":50]) == nil)
}
let rainbow=(0..<20).map{String(format:"#%06x",($0+1)*7007)}
precondition(GlowTarget.parse(["mode":"zones","kind":"follow","gain":38,"pixels":rainbow])==nil)
let painted=GlowTarget.parse(["mode":"zones","kind":"paint","gain":38,"pixels":rainbow])!
let paintWrites=painted.frames(after:solid).filter{$0[1]==4}
precondition(paintWrites.count==20 && paintWrites.allSatisfy{$0.count==9})
precondition(Set(paintWrites.map{$0[6]}) == Set(P06C.segments))
var q = GlowOutbox()
q.offer(solid)
precondition(q.next(initiallyOn:false) == P06C.power(true))
for n in 0..<750 {
    q.offer(target(sample,gain:1+n%100))
    precondition(q.next(initiallyOn:true) == nil)
}
let final = target(sample,gain:73)
q.offer(final)
precondition(q.acknowledged()==nil)
var done = [GlowTarget]()
while let packet = q.next(initiallyOn:true) {
    _ = encoded(packet)
    if let scene = q.acknowledged(){ done.append(scene) }
}
precondition(done == [solid,final])
q.offer(music)
precondition(q.next(initiallyOn:true) == P06C.brightness(35))
q.offer(.off)
precondition(q.acknowledged() == nil)
precondition(q.next(initiallyOn:true) == P06C.power(false))
precondition(q.acknowledged() == .off && q.next(initiallyOn:false) == nil)
q.offer(solid)
_ = q.next(initiallyOn:false)
q.cancel()
precondition(q.acknowledged()==nil && q.next(initiallyOn:false)==nil)

var known = ["#010203","#fffedc","#113355","#0606ff"]
var prior: GlowTarget?
var actual = sample
for step in 0..<500 {
    var expected = [String]()
    for i in 0..<20 {
        let slot = ((step * 19 + i * 5) ^ (step % 7 + i)) % 4
        expected.append(known[slot])
    }
    let wanted=target(expected)
    let frames=wanted.frames(after:prior)
    precondition(frames.count <= (prior == nil ? 7:4))
    var seen = Set<UInt8>()
    for packet in frames where packet[1]==4 {
        _ = encoded(packet)
        let name=String(format:"#%02x%02x%02x",packet[3],packet[4],packet[5])
        for address in packet.dropFirst(6).dropLast(2) {
            precondition(P06C.segments.contains(address) && seen.insert(address).inserted)
            actual[Int(address)-1]=name
        }
    }
    precondition(actual==expected)
    prior=wanted
}
let suite="GlowTests."+UUID().uuidString
let store=UserDefaults(suiteName:suite)!
defer {store.removePersistentDomain(forName:suite)}
var events=[[String:Any]]()
let controller=GlowCoordinator(defaults:store){events.append($0)}
controller.handle(["op":"status"])
controller.handle(["op":"frame","session":0,"mode":"off","kind":"follow"])
controller.handle(["op":"connect","session":0,"choice":"unavailable"])
controller.handle(["op":"start","session":0,"mode":"zones","kind":"follow","pixels":sample,"gain":35])
controller.disconnect()
controller.handle(["op":"scan","session":0]) // dead control page
precondition(events.count==2 && events.allSatisfy{ $0["phase"] as? String=="idle" })
print("PASS GLOW · 20 addresses, 500 strip reconstructions, 750 coalesced frames, power priority, full sound mode and inactive session")

// The only transport used below is this in-memory recorder. It emulates the
// public response callbacks, so WebKit's frames must pass the real coordinator.
final class Recorder: GlowTransport {
    var name="P06C"
    var changed: ((GlowPhase) -> Void)?
    var delivered: ((GlowTarget) -> Void)?
    var snapshot: ((LightState) -> Void)?
    var visits=0,stops=0,pauses=0
    var writes=[GlowTarget]()
    func connect(){ visits += 1; changed?(.connecting) }
    func disconnect(){ stops += 1 }
    func freeze(){ pauses += 1 }
    func replace(){}
    func set(_ target: GlowTarget) {writes.append(target);delivered?(target)}
}
let device=Recorder()
let id=UUID()
store.set(["uuid":id.uuidString,"name":"P06C"],forKey:"Glow.P06C.last")
let manager=GlowCoordinator(defaults:store,makeLink:{name,uuid in
    precondition(name=="P06C" && id==uuid)
    return device
}){ events.append($0) }
func request(_ op:String,_ kind:String="follow",_ mode:String="zones",_ pixels:[String]=sample) {
    manager.handle(["op":op,"session":events.last?["session"] as? Int ?? 0,
                    "mode":mode,"kind":kind,"gain":35,"pixels":pixels])
}
manager.handle(["op":"status"])
precondition(device.visits == 0 && events.last?["recent"] as? Bool == true)
request("connect")
request("start")
precondition(device.visits == 1 && device.writes.isEmpty)
device.snapshot?(LightState(on:false))
device.changed?(.ready)
request("frame")
precondition(device.writes.isEmpty && events.last?["on"] as? Bool == false)
request("start")
precondition(device.writes == [solid] && events.last?["active"] as? String == "follow")
request("frame","music","music")
request("frame","follow","music")
request("start","paint","off")
request("frame","follow","zones",rainbow)
precondition(device.writes.count==1)
request("frame","follow","off")
request("frame")
precondition(device.writes == [solid,.off,solid])
request("freeze");request("frame")
precondition(device.writes.count==3 && device.pauses==1)
request("start","music","music")
request("start","paint","zones",rainbow)
precondition(device.writes[3] == music && device.writes[4].pixels.count==20)
request("powerOff");request("frame")
precondition(device.writes.count==6 && device.writes.last == .off)
let delayed=device.changed
request("disconnect");delayed?(.ready)
request("start")
precondition(device.stops==1 && device.writes.count==6 && events.last?["phase"] as? String=="idle")
request("connect")
device.changed?(.failure("Lost connection"))
request("frame")
precondition(device.stops==2 && device.visits==2 && events.last?["phase"] as? String=="error")
var holding=GlowOutbox()
holding.offer(solid)
_ = holding.next(initiallyOn:true)
holding.offer(music)
holding.freeze()
precondition(holding.acknowledged()==nil)
while holding.next(initiallyOn:true) != nil { _ = holding.acknowledged() }
precondition(holding.last==solid)
print("PASS GLOW · passive connection, arm, blackout, pause, manual painting, switch, stop, dropped radio and delayed callbacks")

// Build synthetic status messages. No device snapshot or paired identifier
// is included in the project.
func statusPacket(preset:UInt8, level:UInt8, on:Bool=true) -> Data {
    var data=Data([0xa1,0x10,0x69,on ? 1:0,0xa0,preset,35,0,level])
    data.append(Data(repeating:0,count:105-data.count))
    let crc=P06C.crc(data)
    data.append(contentsOf:[UInt8(crc & 255),UInt8(crc >> 8)])
    return data
}
func sound(_ value:Int,level:Int=35) -> GlowTarget {
    GlowTarget.parse(["mode":"music","gain":level,"micGain":value])!
}
let silentPreset=statusPacket(preset:0,level:22)
let sound23=statusPacket(preset:5,level:22)
let sound76=statusPacket(preset:5,level:75)
precondition(P06C.decode(silentPreset)?.music==false)
precondition(P06C.decode(sound76)?.sensitivity==75)
precondition(!sound(23).confirmed(by:P06C.decode(silentPreset)!))
precondition(!sound(23).confirmed(by:P06C.decode(sound76)!))
precondition(!sound(23).confirmed(by:P06C.decode(statusPacket(preset:5,level:22,on:false))!))
precondition(sound(23).confirmed(by:P06C.decode(sound23)!))
var damaged=sound76;damaged[8]=22
precondition(P06C.decode(damaged)==nil && P06C.decode(sound76.dropLast())==nil)
precondition(sound(23).frames(after:solid)==[P06C.brightness(35),P06C.music,P06C.sensitivity(22)])
precondition(sound(23).frames(after:sound(76))==[P06C.sensitivity(22)])
precondition(sound(76).frames(after:sound(23))==[P06C.sensitivity(75)])
precondition(sound(76).frames(after:sound(76)).isEmpty)
precondition(sound(23,level:78).frames(after:sound(23))==[P06C.brightness(78),P06C.music])
for n in 1...100 {
    let t=sound(n)
    precondition(t.sensitivity==n-1)
    let packet=P06C.sensitivity(t.sensitivity!)
    precondition(packet[1]==0x17 && packet[3]==n-1)
    _=encoded(packet)
}
for invalid:Any in [0,-1,23.5,101,true,"23",NSNull()] {
    precondition(GlowTarget.parse(["mode":"music","gain":35,"micGain":invalid])==nil)
}

// A whole-strip flash can retire a moving head in a single color command.
// Preemption never interrupts an outstanding ATT write, power or setup.
func fullHit(_ value:String) -> GlowTarget {
    GlowTarget.parse(["mode":"zones","gain":35,"pixels":Array(repeating:value,count:20),
                      "kind":"follow","edge":true])!
}
let dark=fullHit("#000000"),hit=fullHit("#ffffff")
let bands=target((0..<20).map{known[$0%4]})
var urgent=GlowOutbox()
urgent.offer(bands)
precondition(urgent.next(initiallyOn:false)==P06C.power(true))
urgent.offer(hit)
precondition(urgent.next(initiallyOn:true)==nil && urgent.batch==bands)
_ = urgent.acknowledged()
precondition(urgent.next(initiallyOn:true)==P06C.solid)
_ = urgent.acknowledged()
precondition(urgent.next(initiallyOn:true)==P06C.brightness(35))
_ = urgent.acknowledged()
precondition(urgent.next(initiallyOn:true)?[1]==4)
urgent.offer(hit);urgent.offer(dark)
precondition(urgent.next(initiallyOn:true)==nil && urgent.acknowledged()==nil)
precondition(urgent.next(initiallyOn:true)==P06C.color(LampColor(0,0,0)))
precondition(urgent.acknowledged()==dark && urgent.last==dark)
urgent.offer(hit)
precondition(urgent.next(initiallyOn:true)==P06C.color(LampColor(255,255,255)))
urgent.offer(.off)
precondition(urgent.acknowledged()==nil && urgent.next(initiallyOn:true)==P06C.power(false))
precondition(urgent.acknowledged() == .off)
print("PASS GLOW · 100 microphone positions, independent gain, full preset, status checks and priority beat edges")

// Reconnect is scoped to the user's selection. Neither startup nor a radio
// recovery can restore an armed mode. A manual release survives relaunch.
for good in ["P06C","P06C_Z2","SYNC NINJA GLOW","Sync Ninja Glow-A3"] {
    precondition(GlowCoordinator.valid(good))
}
for bad in ["GLOW","P06CXYZ","SYNC NINJA","lamp-P06C","SYNC NINJA GLOW/OTHER"] {
    precondition(!GlowCoordinator.valid(bad))
}
let key="Glow.P06C.last"
var allowed=false
var timers=[(Double,DispatchWorkItem)](), radios=[Recorder](), updates=[[String:Any]]()
store.set(false,forKey:key+".paused")
func makeManager() -> GlowCoordinator {
    GlowCoordinator(defaults:store,permitted:{allowed},later:{timers.append(($0,$1))},makeLink:{_,uuid in
        precondition(uuid==id)
        let lamp=Recorder();radios.append(lamp);return lamp
    }){updates.append($0)}
}
let resumeController=makeManager()
resumeController.resume()
precondition(radios.isEmpty)
allowed=true
resumeController.resume();resumeController.resume()
precondition(radios.count==1)
radios[0].snapshot?(P06C.decode(sound76)!)
radios[0].changed?(.ready)
precondition(updates.last?["name"] as? String=="SYNC NINJA GLOW" && updates.last?["micGain"] as? Int==76)
precondition(updates.last?["active"] as? String=="" && radios[0].writes.isEmpty)
radios[0].changed?(.failure("Lost connection"))
for delay:Double in [1,3,8,18] {
    precondition(timers.count==1 && timers[0].0==delay)
    timers.removeFirst().1.perform()
    radios.last!.changed?(.failure("Unavailable"))
}
precondition(radios.count==5 && timers.isEmpty && updates.last?["retrying"] as? Bool==false)
resumeController.resume()
precondition(radios.count==6)
radios.last!.changed?(.ready)
radios.last!.changed?(.failure("Lost connection"))
precondition(timers.count==1 && timers[0].0==1)
resumeController.handle(["op":"disconnect","session":updates.last!["session"]!])
timers.removeFirst().1.perform()
let relaunched=makeManager()
relaunched.resume()
precondition(radios.count==6 && radios.allSatisfy{$0.writes.isEmpty})
relaunched.handle(["op":"automatic","session":0,"enabled":true])
precondition(radios.count==7)
relaunched.handle(["op":"automatic","session":updates.last!["session"]!,"enabled":false])
relaunched.resume()
precondition(radios.count==7 && radios[6].stops==1 && updates.last?["automatic"] as? Bool==false)
print("PASS GLOW · named passive reconnect, permission gate, retry limit, manual disconnect, cancellation and opt-out")
