import AppKit

// Native non-key controls leave keyboard shortcuts with the DJ software.
// The controller owns all clocks, selection, lyrics and saved preferences.
private enum Ink {
    static let white = NSColor(white: 0.975, alpha: 1)
    static let dim = NSColor(white: 0.70, alpha: 1)
    static let red = NSColor(srgbRed: 1, green: 0.19, blue: 0.15, alpha: 1)
    static let blush = NSColor(srgbRed: 1, green: 0.43, blue: 0.39, alpha: 1)
    static let rail = NSColor.white.withAlphaComponent(0.13)

    static func fill(_ r: NSRect, _ color: NSColor, _ radius: CGFloat = 0) {
        color.setFill()
        NSBezierPath(roundedRect: r, xRadius: radius, yRadius: radius).fill()
    }
    static func text(_ string: String, in r: NSRect, font: NSFont, color: NSColor, align: NSTextAlignment = .left) {
        let para = NSMutableParagraphStyle()
        para.lineBreakMode = .byTruncatingTail
        para.alignment = align
        let content = NSAttributedString(string: string, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: para])
        let h = ceil(content.size().height)
        content.draw(in: NSRect(x: r.minX, y: floor(r.midY-h/2), width: r.width, height: h))
    }
    // Show just the stage's current sentence. Keep the panel and all click
    // targets stationary when a longer line needs a second baseline.
    static func lyric(_ string:String,in r:NSRect){
        let font=NSFont.systemFont(ofSize:14,weight:.semibold)
        if (string as NSString).size(withAttributes:[.font:font]).width<=r.width{
            text(string,in:r,font:font,color:white)
            return
        }
        let para=NSMutableParagraphStyle()
        para.lineBreakMode = .byWordWrapping
        para.lineBreakStrategy = .standard
        para.maximumLineHeight=15
        let words=NSAttributedString(string:string,attributes:[.font:NSFont.systemFont(ofSize:12,weight:.semibold),
            .foregroundColor:white,.paragraphStyle:para])
        let opts:NSString.DrawingOptions=[.usesLineFragmentOrigin,.truncatesLastVisibleLine]
        let h=min(30,ceil(words.boundingRect(with:NSSize(width:r.width,height:64),options:opts).height))
        words.draw(with:NSRect(x:r.minX,y:r.midY-h/2,width:r.width,height:h),options:opts)
    }
    private static var icons=[String:NSImage]()
    static func symbol(_ name: String, box: NSRect, tint: NSColor, size: CGFloat = 13) {
        let key=name+String(describing:size)+tint.description
        let image:NSImage
        if let cached=icons[key]{image=cached}
        else{
            guard let glyph = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
                .withSymbolConfiguration(.init(pointSize:size,weight:.semibold)), let copy=glyph.copy() as? NSImage else {return}
            image=copy
            image.isTemplate=false
            image.lockFocus()
            tint.set()
            NSRect(origin:.zero,size:image.size).fill(using:.sourceAtop)
            image.unlockFocus()
            icons[key]=image
        }
        image.draw(in: NSRect(x: (box.midX-image.size.width/2).rounded(), y: (box.midY-image.size.height/2).rounded(),
                              width: image.size.width, height: image.size.height), from: .zero, operation: .sourceOver,
                   fraction: 1, respectFlipped: true, hints: nil)
    }
}

private final class MiniKey: NSButton {
    var invoke: (() -> Void)?
    var paint: ((NSRect,Bool) -> Void)?
    private var hover = false
    private var region: NSTrackingArea?
    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let region {removeTrackingArea(region)}
        let a = NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited,.activeAlways,.inVisibleRect], owner: self)
        addTrackingArea(a);region=a
    }
    override func mouseEntered(with event:NSEvent) { hover=true;needsDisplay=true }
    override func mouseExited(with event:NSEvent) { hover=false;needsDisplay=true }
    override func draw(_ dirtyRect:NSRect) {
        paint?(bounds, hover && isEnabled)
        if isHighlighted {Ink.fill(bounds, NSColor.black.withAlphaComponent(0.25), 7)}
    }
    @objc func tapped() { if isEnabled {invoke?()} }
}

private final class MiniSurface: NSView {
    var source = "", connected = false
    var zh = true
    let logo: NSImage?
    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { false }
    override func acceptsFirstMouse(for event:NSEvent?) -> Bool { true }
    init(frame: NSRect, resources: URL) {
        logo = NSImage(contentsOf:resources.appendingPathComponent("logo.svg"))
        super.init(frame:frame)
    }
    required init?(coder:NSCoder){fatalError()}
    override func resetCursorRects(){
        super.resetCursorRects()
        addCursorRect(NSRect(x:5,y:2,width:217,height:33),cursor:.openHand)
    }
    override func draw(_ dirtyRect:NSRect){
        let outer = NSBezierPath(roundedRect:bounds.insetBy(dx:0.5,dy:0.5), xRadius:15, yRadius:15)
        NSColor(white:0.079,alpha:1).setFill();outer.fill()
        NSColor(white:0.29,alpha:1).setStroke();outer.stroke()
        if let logo {
            logo.draw(in:NSRect(x:11,y:8,width:100,height:21),from:.zero,operation:.sourceOver,fraction:1,respectFlipped:true,hints:nil)
        } else {
            Ink.text("SYNC NINJA",in:NSRect(x:14,y:3,width:98,height:31),font:.systemFont(ofSize:14,weight:.heavy),color:Ink.white)
        }
        Ink.fill(NSRect(x:119,y:11,width:1,height:15),Ink.rail)
        Ink.fill(NSRect(x:132,y:15,width:7,height:7),connected ? NSColor.systemGreen : NSColor.systemOrange,4)
        Ink.text(source,in:NSRect(x:145,y:4,width:82,height:29),font:.systemFont(ofSize:12,weight:.semibold),color:Ink.dim)
        if source.isEmpty {return}
        if subviews.first(where:{$0.identifier?.rawValue=="line"})?.isHidden == true,
           subviews.first(where:{$0.identifier?.rawValue=="track0"})?.isHidden != false {
            let empty = connected ? (zh ? "等待载入歌曲" : "Waiting for a track") : (zh ? "等待连接" : "Waiting for connection")
            Ink.text(empty,in:NSRect(x:12,y:38,width:bounds.width-24,height:34),font:.systemFont(ofSize:14,weight:.medium),color:Ink.dim,align:.center)
        }
    }
}

final class MiniConsole: NSPanel {
    typealias State = [String:Any]
    var action: ((State)->Void)?
    var restore: (() -> Void)?
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
    private let surface:MiniSurface
    private let defaults:UserDefaults
    private var controls = [String:MiniKey]()
    private var snapshot = State()
    private var firstOpen = true
    private var placing = false
    private var grab:(start:NSPoint,mouse:CGPoint?,offset:NSPoint)?
    override func sendEvent(_ event:NSEvent) {
        switch event.type{
        case .leftMouseDown:
            grab=nil
            let p=event.locationInWindow
            if p.y>frame.height-37 && p.x<225 {
                if event.clickCount==2 {restore?();return}
                grab=(frame.origin,event.cgEvent?.location,p)
                return
            }
        case .leftMouseDragged:
            if let g=grab{
                let destination:NSPoint
                if let first=g.mouse,let point=event.cgEvent?.location{
                    destination=NSPoint(x:g.start.x+point.x-first.x,y:g.start.y+first.y-point.y)
                }else{
                    let point=convertPoint(toScreen:event.locationInWindow)
                    destination=NSPoint(x:point.x-g.offset.x,y:point.y-g.offset.y)
                }
                let pointer=NSPoint(x:destination.x+g.offset.x,y:destination.y+g.offset.y)
                let target=NSScreen.screens.first{$0.frame.contains(pointer)} ?? screen
                place(NSRect(origin:destination,size:frame.size),in:target)
                return
            }
        case .leftMouseUp:
            if grab != nil {grab=nil;remember();return}
        default:break
        }
        super.sendEvent(event)
    }
    private static let width:CGFloat = 344
    private static let storageKey = "MiniConsoleOrigin"
    init(resources: URL, defaults:UserDefaults = .standard) {
        self.defaults=defaults
        let frame=NSRect(x:0,y:0,width:Self.width,height:146)
        surface=MiniSurface(frame:frame,resources:resources)
        super.init(contentRect:frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        isReleasedWhenClosed=false
        isFloatingPanel=true
        hidesOnDeactivate=false
        becomesKeyOnlyIfNeeded=true
        isMovable=true
        isMovableByWindowBackground=false
        isOpaque=false
        hasShadow=true
        backgroundColor = .clear
        level = .statusBar
        collectionBehavior=[.canJoinAllSpaces,.canJoinAllApplications,.fullScreenAuxiliary,.ignoresCycle,.transient]
        animationBehavior = .none
        contentView=surface
        title="SYNC NINJA · Mini"
        for id in ["expand","auto","track0","track1","track2","track3","line","delay","reset","advance","lyrics","fx"] {
            let b=MiniKey(frame:.zero)
            b.identifier=NSUserInterfaceItemIdentifier(rawValue:id)
            b.title="";b.isBordered=false;b.focusRingType = .none
            b.target=b;b.action = #selector(MiniKey.tapped)
            b.invoke = { [weak self] in self?.activate(id) }
            b.isHidden=true
            surface.addSubview(b)
            controls[id]=b
        }
        update(["zh":true])
    }

    private func activate(_ id:String) {
        if id=="expand"{restore?();return}
        var event:State=["name":id]
        if id.hasPrefix("track"),let n=Int(id.suffix(1)),let rows=snapshot["decks"] as? [State],rows.indices.contains(n){
            event=["name":"deck","i":rows[n]["i"] ?? -1,"token":rows[n]["token"] ?? -1]
        } else if ["delay","reset","advance"].contains(id) {
            event["i"]=snapshot["active"]
            event["token"]=snapshot["token"]
        } else if id=="line" {
            if snapshot["blackout"] as? Bool == true {event["name"]="restoreStage"}
            else if snapshot["canFind"] as? Bool == true {
                event["name"]="find"
                event["i"]=snapshot["active"]
                event["token"]=snapshot["token"]
            }else{return}
        }
        action?(event)
    }

    private func key(_ id:String,_ r:NSRect,_ label:String,enabled:Bool=true,paint:@escaping (NSRect,Bool)->Void){
        guard let b=controls[id] else{return}
        b.frame=r;b.isEnabled=enabled;b.isHidden=false
        if b.toolTip != label {b.toolTip=label;b.setAccessibilityLabel(label)}
        b.paint=paint;b.needsDisplay=true
    }

    private func badge(_ id:String, _ text:String, _ r:NSRect, _ label:String,
                       on:Bool=false, enabled:Bool=true, icon:String?=nil, small:Bool=false) {
        key(id,r,label,enabled:enabled){ box,hover in
            let color = !enabled ? NSColor(white:0.43,alpha:1) : on ? Ink.white : Ink.dim
            let bg = on ? Ink.red.withAlphaComponent(hover ? 0.38:0.18) : NSColor.white.withAlphaComponent(hover ? 0.145:0.063)
            Ink.fill(box,bg,small ? 12:7)
            if on{
                let outline=NSBezierPath(roundedRect:box.insetBy(dx:0.5,dy:0.5),xRadius:small ? 12:7,yRadius:small ? 12:7)
                Ink.red.withAlphaComponent(0.4).setStroke();outline.stroke()
            }
            var area=box
            if let icon {
                let width=text.isEmpty ? box.width:29
                Ink.symbol(icon,box:NSRect(x:0,y:0,width:width,height:box.height),tint:on ? Ink.blush:color,size:small ? 11:12)
                if !text.isEmpty{area.origin.x+=22;area.size.width-=28}
            }
            if !text.isEmpty{
                let font:NSFont=id=="reset" ? .monospacedDigitSystemFont(ofSize:11.5,weight:.semibold):.systemFont(ofSize:12,weight:.semibold)
                Ink.text(text,in:area,font:font,color:color,align:.center)
            }
        }
    }

    func update(_ state:State){
        snapshot=state
        let zh=(state["zh"] as? Bool) != false
        func t(_ cn:String,_ en:String)->String{zh ? cn:en}
        let rows=(state["decks"] as? [State] ?? []).prefix(4)
        let source=state["source"] as? String ?? ""
        let hasShares=rows.contains{($0["share"] as? Int ?? -1)>=0}
        surface.zh=zh;surface.source=source
        surface.connected=state["connected"] as? Bool == true
        let active=state["active"] as? Int ?? -1, pin=state["pinned"] as? Int ?? -1
        let hasDecks=rows.contains{($0["i"] as? Int ?? -1)>=0}
        let top:CGFloat=37
        let y=top+CGFloat(max(1,rows.count))*38
        let height=y+(rows.isEmpty ? 8:32)+42
        if frame.height != height {
            let next=NSRect(x:frame.minX,y:frame.maxY-height,width:Self.width,height:height)
            place(next,in:screen)
        }
        surface.needsDisplay=true
        badge("expand","",NSRect(x:300,y:6,width:32,height:25),t("回到控制台 ⌘1","Show control ⌘1"),icon:"arrow.up.left.and.arrow.down.right")
        controls["auto"]?.isHidden = !hasDecks
        if hasDecks{
            badge("auto",pin<0 ? t("自动","Auto") : String(Array("ABCD")[min(3,pin)]),
                  NSRect(x:228,y:6,width:65,height:25),pin<0 ? t("自动跟随","Automatic selection"):t("恢复自动跟随","Resume auto selection"),
                  on:pin>=0,icon:pin>=0 ? "lock.fill":"arrow.triangle.2.circlepath",small:true)
        }
        for n in 0..<4 {
            let id="track\(n)"
            guard n<rows.count else{controls[id]?.isHidden=true;continue}
            let row=rows[n],i=row["i"] as? Int ?? -1
            let title=row["title"] as? String ?? "", artist=row["artist"] as? String ?? ""
            let time=row["time"] as? String ?? "--:--"
            let bpm=row["bpm"] as? Int ?? 0
            let deck=(0..<4).contains(i) ? String(Array("ABCD")[i]):"♪"
            let selected=i==active,playing=row["playing"] as? Bool == true
            let share=row["share"] as? Int ?? -1
            let pct=share>=0 ? "\(share)%":!hasShares && bpm>0 ? "\(bpm)":""
            let detail=share<0 ? "" : (state["meter"] as? Bool == true ? t("电平占比 ","Level "):t("推子占比 ","Fader "))+pct
            let bar=row["progress"] as? Int ?? -1
            let desc=[deck,title,artist,bpm>0 ? "\(bpm) BPM":"",detail,
                      i<0 ? "" : pin==i ? t("恢复自动跟随","Resume auto selection"):t("锁定歌词","Lock lyrics")].filter{!$0.isEmpty}.joined(separator:" · ")
            key(id,NSRect(x:10,y:top+CGFloat(n)*38,width:324,height:35),desc,enabled:i>=0){ r,hover in
                Ink.fill(r,selected ? Ink.red.withAlphaComponent(hover ? 0.22:0.12):NSColor.white.withAlphaComponent(hover ? 0.115:0.048),7)
                Ink.fill(NSRect(x:6,y:6,width:23,height:23),selected ? Ink.red:NSColor.white.withAlphaComponent(0.105),6)
                Ink.text(deck,in:NSRect(x:6,y:6,width:23,height:23),font:.systemFont(ofSize:12,weight:.bold),color:Ink.white,align:.center)
                if time != "--:--" {Ink.symbol(playing ? "play.fill":"pause.fill",box:NSRect(x:32,y:2,width:17,height:29),tint:selected ? Ink.blush:Ink.dim,size:9)}
                Ink.text(title,in:NSRect(x:52,y:2,width:161,height:29),font:.systemFont(ofSize:13.5,weight:.semibold),color:Ink.white)
                Ink.text(time,in:NSRect(x:214,y:2,width:54,height:29),font:.monospacedDigitSystemFont(ofSize:12.5,weight:.medium),color:Ink.dim,align:.right)
                Ink.text(pct,in:NSRect(x:269,y:2,width:47,height:29),font:.monospacedDigitSystemFont(ofSize:12.5,weight:.bold),color:selected && share>=0 ? Ink.blush:Ink.dim,align:.right)
                if bar>=0 {
                    let rail=NSRect(x:52,y:29,width:264,height:2)
                    Ink.fill(rail,Ink.rail,1)
                    Ink.fill(NSRect(x:52,y:29,width:264*CGFloat(bar)/210,height:2),selected ? Ink.red:Ink.dim,1)
                }
            }
        }
        let blackout=state["blackout"] as? Bool == true
        controls["line"]?.isHidden=rows.isEmpty && !blackout
        if !rows.isEmpty || blackout {
            let actual=state["isLyric"] as? Bool == true
            let find=state["canFind"] as? Bool == true
            let line=blackout ? t("恢复舞台","Restore stage"):(state["line"] as? String ?? "")
            let lineY=rows.isEmpty ? top:y
            key("line",NSRect(x:12,y:lineY,width:320,height:30),line,enabled:blackout||find){box,hover in
                if blackout || (hover&&find){Ink.fill(box,Ink.red.withAlphaComponent(hover ? 0.25:0.14),6)}
                let icon = blackout ? "eye.slash" : find ? "magnifyingglass":"quote.opening"
                Ink.symbol(icon,box:NSRect(x:0,y:1,width:25,height:28),tint:actual||find ? Ink.blush:Ink.dim,size:12)
                let area=NSRect(x:29,y:0,width:289,height:30)
                if actual {Ink.lyric(line,in:area)}
                else{Ink.text(line,in:area,font:.systemFont(ofSize:13,weight:.medium),color:blackout||find ? Ink.white:Ink.dim)}
            }
        }
        let controlsY=height-41
        let adjust=state["canAdjust"] as? Bool == true
        let offset=state["offset"] as? Int ?? 0
        let number=(offset>0 ? "+":"")+String(offset)
        let value=abs(offset)<10000 ? number+" ms":String(format:"%+.1f s",Double(offset)*0.001)
        func box(_ x:CGFloat,_ w:CGFloat)->NSRect {NSRect(x:x,y:controlsY,width:w,height:30)}
        badge("delay","",box(11,32),t("歌词延后 100 毫秒","Delay lyrics by 100 ms"),enabled:adjust,icon:"minus")
        badge("reset",adjust ? value:"— ms",box(46,74),t("重置歌词偏移","Reset timing"),enabled:adjust)
        badge("advance","",box(123,32),t("歌词提前 100 毫秒","Advance lyrics by 100 ms"),enabled:adjust,icon:"plus")
        let lyrics=state["lyrics"] as? Bool == true,fx=state["fx"] as? Bool == true
        badge("lyrics",t("歌词","Lyrics"),box(166,85),lyrics ? t("隐藏歌词","Hide lyrics"):t("显示歌词","Show lyrics"),on:lyrics,icon:"text.bubble")
        badge("fx",t("动效","FX"),box(257,76),fx ? t("关闭动效","Turn effects off"):t("开启动效","Turn effects on"),on:fx,icon:"waveform")
    }

    // Store the upper edge so changing the number of decks doesn't move the
    // drag area. Never leave the panel stranded on a disconnected display.
    private func place(_ rect:NSRect,in target:NSScreen?){
        var proposed=rect
        if let area=(target ?? NSScreen.main ?? NSScreen.screens.first)?.visibleFrame {
            proposed.origin.x=max(area.minX,min(rect.minX,area.maxX-rect.width))
            proposed.origin.y=max(area.minY,min(rect.minY,area.maxY-rect.height))
        }
        placing=true
        setFrame(proposed.integral,display:true)
        placing=false
    }
    func keepOnScreen(){place(frame,in:screen)}
    func present(near target:NSScreen?, avoiding stage:NSScreen?){
        var display=target ?? screen ?? NSScreen.main
        var upper:NSPoint?
        if let position=defaults.array(forKey:Self.storageKey) as? [Double],position.count==2 {
            let point=NSPoint(x:position[0],y:position[1])
            let mid=NSPoint(x:point.x+Self.width*0.5,y:point.y-24)
            if let saved=NSScreen.screens.first(where:{$0.frame.contains(mid)}),saved != stage || saved==target{
                upper=point;display=saved
            }
        }
        if let stage,display==stage,let other=NSScreen.screens.first(where:{$0 != stage}){
            display=other;upper=nil
        }
        if let area=display?.visibleFrame {
            let start=upper ?? NSPoint(x:area.maxX-frame.width-20,y:area.maxY-24)
            place(NSRect(x:start.x,y:start.y-frame.height,width:frame.width,height:frame.height),in:display)
        }
        firstOpen=false
        orderFrontRegardless()
    }
    func remember(){
        guard !firstOpen,!placing,frame.origin.x.isFinite,frame.origin.y.isFinite else{return}
        defaults.set([Double(frame.minX),Double(frame.maxY)],forKey:Self.storageKey)
    }
}
