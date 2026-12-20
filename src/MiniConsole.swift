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
    // Keep the active cue at full opacity. Keep the panel and all click
    // targets stationary when a longer line needs a second baseline.
    static func lyric(_ string:String,in r:NSRect,next:Bool=false){
        let weight:NSFont.Weight=next ? .medium : .semibold
        let color=next ? NSColor(white:0.76,alpha:1) : white
        let font=NSFont.systemFont(ofSize:next ? 12.5:14,weight:weight)
        if (string as NSString).size(withAttributes:[.font:font]).width<=r.width{
            text(string,in:r,font:font,color:color)
            return
        }
        let para=NSMutableParagraphStyle()
        para.lineBreakMode = .byWordWrapping
        para.lineBreakStrategy = .standard
        para.maximumLineHeight=next ? 13.5:15
        let words=NSAttributedString(string:string,attributes:[.font:NSFont.systemFont(ofSize:next ? 11:12,weight:weight),
            .foregroundColor:color,.paragraphStyle:para])
        let opts:NSString.DrawingOptions=[.usesLineFragmentOrigin,.truncatesLastVisibleLine]
        let h=min(r.height,ceil(words.boundingRect(with:NSSize(width:r.width,height:64),options:opts).height))
        words.draw(with:NSRect(x:r.minX,y:r.midY-h/2,width:r.width,height:h),options:opts)
    }
    private static var icons=[String:NSImage]()
    static func symbol(_ name: String, box: NSRect, tint: NSColor, size: CGFloat = 13) {
        let key=name+String(describing:size)+tint.description
        let image:NSImage
        if let cached=icons[key]{image=cached}
        else{
            guard let glyph = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
                .withSymbolConfiguration(.init(pointSize:2*size,weight:.semibold)), let copy=glyph.copy() as? NSImage else {return}
            image=copy
            image.isTemplate=false
            image.lockFocus()
            tint.set()
            NSRect(origin:.zero,size:image.size).fill(using:.sourceAtop)
            image.unlockFocus()
            icons[key]=image
        }
        let w=image.size.width/2,h=image.size.height/2
        image.draw(in: NSRect(x: (box.midX-w/2).rounded(), y: (box.midY-h/2).rounded(),
                              width: w, height: h), from: .zero, operation: .sourceOver,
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
    var canStretch = false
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
        addCursorRect(NSRect(x:5,y:2,width:150,height:33),cursor:.openHand)
        if canStretch {
            addCursorRect(NSRect(x:5,y:bounds.height-14,width:bounds.width-10,height:14),cursor:.resizeUpDown)
        }
    }
    override func draw(_ dirtyRect:NSRect){
        let outer = NSBezierPath(roundedRect:bounds.insetBy(dx:0.5,dy:0.5), xRadius:15, yRadius:15)
        NSColor(white:0.079,alpha:1).setFill();outer.fill()
        NSColor(white:0.29,alpha:1).setStroke();outer.stroke()
        if canStretch {
            Ink.fill(NSRect(x:bounds.midX-23,y:bounds.maxY-9,width:46,height:3),NSColor(white:0.46,alpha:1),1.5)
        }
        if let logo {
            logo.draw(in:NSRect(x:11,y:10,width:79,height:17),from:.zero,operation:.sourceOver,fraction:1,respectFlipped:true,hints:nil)
        } else {
            Ink.text("SYNC NINJA",in:NSRect(x:11,y:3,width:80,height:31),font:.systemFont(ofSize:12,weight:.heavy),color:Ink.white)
        }
        Ink.fill(NSRect(x:99,y:15,width:7,height:7),connected ? NSColor.systemGreen : NSColor.systemOrange,4)
        Ink.text(source,in:NSRect(x:111,y:4,width:47,height:29),font:.systemFont(ofSize:12,weight:.semibold),color:Ink.dim)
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
    private static let zoomKey="MiniConsoleZoom"
    private static let linesKey="MiniConsoleCueCount"
    private static let step:CGFloat=21
    private var enlarged=false
    private var wantedLines=2
    private var shownLines=2
    private var resize:(mouseY:CGFloat,count:Int)?
    private var grab:(start:NSPoint,mouse:CGPoint?,offset:NSPoint)?
    override func sendEvent(_ event:NSEvent) {
        switch event.type{
        case .leftMouseDown:
            grab=nil;resize=nil
            let p=event.locationInWindow
            let local=surface.convert(p,from:nil)
            if surface.canStretch && local.y>=surface.bounds.height-14 {
                if event.clickCount>=2 {
                    wantedLines=2
                    defaults.set(2,forKey:Self.linesKey)
                    update(snapshot);remember()
                    return
                }
                resize=(convertPoint(toScreen:p).y,shownLines)
                return
            }
            if local.y<37 && local.x<159 {
                if event.clickCount==2 {restore?();return}
                grab=(frame.origin,event.cgEvent?.location,p)
                return
            }
        case .leftMouseDragged:
            if let drag=resize {
                // Use screen coordinates as the panel origin moves under the
                // pointer. Snap by whole cues so the last row is never clipped.
                let dy=drag.mouseY-convertPoint(toScreen:event.locationInWindow).y
                let scale=frame.width/Self.width
                let n=max(2,min(12,drag.count+Int((dy/(Self.step*scale)).rounded())))
                if n != wantedLines {wantedLines=n;update(snapshot)}
                return
            }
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
            if resize != nil {
                resize=nil;defaults.set(wantedLines,forKey:Self.linesKey);remember();return
            }
            if grab != nil {grab=nil;remember();return}
        default:break
        }
        super.sendEvent(event)
    }
    private static let width:CGFloat = 344
    private static let storageKey = "MiniConsoleOrigin"
    init(resources: URL, defaults:UserDefaults = .standard) {
        self.defaults=defaults
        enlarged=defaults.bool(forKey:Self.zoomKey)
        wantedLines=max(2,min(12,defaults.integer(forKey:Self.linesKey)))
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
        surface.autoresizesSubviews=false
        contentView=surface
        title="SYNC NINJA · Mini"
        for id in ["expand","zoom","auto","track0","track1","track2","track3","line","delay","reset","advance","lyrics","fx","strobe","hold","brand"] {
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
        if id=="zoom"{
            enlarged.toggle()
            defaults.set(enlarged,forKey:Self.zoomKey)
            update(snapshot);remember()
            return
        }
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
        let blackout=state["blackout"] as? Bool == true
        let canRead = !rows.isEmpty && !blackout && state["lyrics"] as? Bool == true && state["canAdjust"] as? Bool == true
        let area=(screen ?? NSScreen.main)?.visibleFrame
        let base=y+(rows.isEmpty ? 8 : canRead ? 60 : 32)+(canRead ? 47 : 42)
        let scale=min(enlarged ? 1.5 : 1, (area?.width ?? 1200)/Self.width, (area?.height ?? 1000)/base)
        let capacity=2+max(0,Int(((area?.height ?? 1000)/scale-base)/Self.step))
        shownLines=canRead ? min(wantedLines,capacity) : 2
        let height=base+Self.step*CGFloat(shownLines-2)
        let logical=NSSize(width:Self.width,height:height)
        let size=NSSize(width:round(Self.width*scale),height:round(height*scale))
        let resizeChanged=surface.canStretch != canRead
        surface.canStretch=canRead
        if size != frame.size || abs(surface.bounds.height-height)>0.01 ||
           abs(surface.bounds.width-Self.width)>0.01 {
            // Preserve the top edge and nearest side. Hit testing and drawing
            // share the same AppKit conversion, including on Retina displays.
            let right=area.map{frame.midX>$0.midX} ?? false
            let x=right ? frame.maxX-size.width : frame.minX
            place(NSRect(x:x,y:frame.maxY-size.height,width:size.width,height:size.height),in:screen)
            surface.bounds=NSRect(origin:.zero,size:logical)
            invalidateCursorRects(for:surface)
        } else if resizeChanged {invalidateCursorRects(for:surface)}
        surface.needsDisplay=true
        let held=state["hold"] as? Bool == true
        badge("hold","",NSRect(x:160,y:6,width:28,height:25),
              held ? t("退出待机","Leave standby"):t("保持待机画面","Hold standby screen"),
              on:held,icon:"pause.rectangle")
        badge("zoom","",NSRect(x:194,y:6,width:28,height:25),
              enlarged ? t("缩回原大小","Return to actual size"):t("放大浮窗至 150%","Enlarge Mini to 150%"),
              on:enlarged,icon:enlarged ? "minus.magnifyingglass":"plus.magnifyingglass")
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
        controls["line"]?.isHidden=rows.isEmpty && !blackout
        if !rows.isEmpty || blackout {
            let actual=state["isLyric"] as? Bool == true
            let find=state["canFind"] as? Bool == true
            let line=blackout ? t("恢复舞台","Restore stage"):(state["line"] as? String ?? "")
            let lineY=rows.isEmpty ? top:y
            let following = canRead ? Array((state["following"] as? [String] ?? []).prefix(shownLines-1)) : []
            let caption=([line]+following).joined(separator:"\n")
            let extent:CGFloat=canRead ? 37+Self.step*CGFloat(shownLines-1) : 30
            key("line",NSRect(x:12,y:lineY,width:320,height:extent),caption,enabled:blackout||find){box,hover in
                if blackout || (hover&&find){Ink.fill(box,Ink.red.withAlphaComponent(hover ? 0.25:0.14),6)}
                let icon = blackout ? "eye.slash" : find ? "magnifyingglass":"quote.opening"
                Ink.symbol(icon,box:NSRect(x:0,y:1,width:25,height:28),tint:actual||find ? Ink.blush:Ink.dim,size:12)
                let area=NSRect(x:29,y:0,width:289,height:30)
                if actual {Ink.lyric(line,in:area)}
                else{Ink.text(line,in:area,font:.systemFont(ofSize:13,weight:.medium),color:blackout||find ? Ink.white:Ink.dim)}
                for (index,words) in following.enumerated() {
                    if index==0{
                        let row=NSRect(x:29,y:29,width:289,height:28)
                        Ink.lyric(words,in:row,next:true)
                        Ink.symbol("arrow.turn.down.right",box:NSRect(x:0,y:row.minY,width:25,height:row.height),tint:Ink.dim,size:10)
                    }else{
                        let row=NSRect(x:29,y:36+Self.step*CGFloat(index),width:289,height:Self.step)
                        Ink.text(words,in:row,font:.systemFont(ofSize:12,weight:.medium),color:NSColor(white:0.60,alpha:1))
                    }
                }
            }
        }
        let controlsY=height-(canRead ? 46:41)
        let adjust=state["canAdjust"] as? Bool == true
        let offset=state["offset"] as? Int ?? 0
        let number=(offset>0 ? "+":"")+String(offset)
        let value=abs(offset)<10000 ? number+" ms":String(format:"%+.1f s",Double(offset)*0.001)
        func box(_ x:CGFloat,_ w:CGFloat)->NSRect {NSRect(x:x,y:controlsY,width:w,height:30)}
        badge("delay","",box(11,32),t("歌词延后 100 毫秒","Delay lyrics by 100 ms"),enabled:adjust,icon:"minus")
        badge("reset",adjust ? value:"— ms",box(46,74),t("重置歌词偏移","Reset timing"),enabled:adjust)
        badge("advance","",box(123,32),t("歌词提前 100 毫秒","Advance lyrics by 100 ms"),enabled:adjust,icon:"plus")
        let lyrics=state["lyrics"] as? Bool == true,fx=state["fx"] as? Bool == true
        let branded=state["canBrand"] as? Bool == true, mark=state["brand"] as? Bool == true
        controls["brand"]?.isHidden = !branded
        badge("lyrics",branded ? "":t("歌词","Lyrics"),branded ? box(162,42):box(162,74),lyrics ? t("隐藏歌词","Hide lyrics"):t("显示歌词","Show lyrics"),on:lyrics,icon:"text.bubble")
        badge("fx",branded ? "":t("动效","FX"),branded ? box(208,42):box(240,57),fx ? t("关闭动效","Turn effects off"):t("开启动效","Turn effects on"),on:fx,icon:"waveform")
        if branded {
            badge("brand","",box(254,43),mark ? t("隐藏 Logo","Hide logo"):t("显示 Logo","Show logo"),on:mark,icon:"seal")
        }
        let lit=state["strobe"] as? Bool == true, available=state["canStrobe"] as? Bool == true
        let hint=lit ? t("关闭爆闪","Turn strobe off"):t("开启爆闪","Turn strobe on")
        badge("strobe","",box(301,32),available ? hint:t("请先开启动效并调高强度","Turn on Effects and raise Intensity"),
              on:lit,enabled:available,icon:lit ? "bolt.fill":"bolt")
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
    func keepOnScreen(){update(snapshot);place(frame,in:screen)}
    func present(near target:NSScreen?, avoiding stage:NSScreen?){
        var display=target ?? screen ?? NSScreen.main
        var upper:NSPoint?
        if let position=defaults.array(forKey:Self.storageKey) as? [Double],position.count==2 {
            let point=NSPoint(x:position[0],y:position[1])
            let mid=NSPoint(x:point.x+frame.width*0.5,y:point.y-24)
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
        update(snapshot)
        orderFrontRegardless()
    }
    func remember(){
        guard !firstOpen,!placing,frame.origin.x.isFinite,frame.origin.y.isFinite else{return}
        defaults.set([Double(frame.minX),Double(frame.maxY)],forKey:Self.storageKey)
    }
}
