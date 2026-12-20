// Run bash test.sh at the repository root. The panel and WebKit views use
// synthetic deck events only. No user library, real Remote client or OSC.
import AppKit
import WebKit

let tests=URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("tests")
let source = CommandLine.arguments.count > 1
    ? URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL.appendingPathComponent("Contents/Resources")
    : tests.deletingLastPathComponent().appendingPathComponent("src")
let exercise = try String(contentsOf: tests.appendingPathComponent("Compatibility.js"), encoding: .utf8)
let sample = try String(contentsOf: tests.appendingPathComponent("StageSnapshot.js"), encoding: .utf8)
guard FileManager.default.fileExists(atPath: source.appendingPathComponent("index.html").path)
    else { print("Missing app resources",source.path); exit(2) }

// Keep the real non-key panel off screen. Exercise the same event routing,
// view coordinates and defaults as a drag over a fullscreen DJ application.
func miniLayoutChecks() {
    let domain="MiniTests."+UUID().uuidString
    guard let defaults=UserDefaults(suiteName:domain) else {fatalError("No test preferences")}
    defer{defaults.removePersistentDomain(forName:domain)}
    let panel=MiniConsole(resources:source,defaults:defaults)
    let lead:[String:Any]=["i":0,"title":"Night","time":"00:07","progress":20,"share":60]
    let state:[String:Any]=["source":"djay","active":0,"decks":[lead,lead],"isLyric":true,
        "line":"Now","following":(1...11).map{"Line "+String($0)},"canAdjust":true,"lyrics":true,"canStrobe":true]
    panel.update(state)
    if let screen=NSScreen.main?.visibleFrame{
        panel.setFrameTopLeftPoint(NSPoint(x:screen.minX+15,y:screen.maxY-15))
    }
    func key(_ name:String, in target:MiniConsole)->NSButton{
        target.contentView!.subviews.first{$0.identifier?.rawValue==name} as! NSButton
    }
    func labels(_ p:MiniConsole)->[String]{
        key("line",in:p).toolTip?.components(separatedBy:"\n") ?? []
    }
    func mouse(_ kind:NSEvent.EventType,_ position:NSPoint,_ count:Int){
        let local=panel.convertPoint(fromScreen:position)
        let e=NSEvent.mouseEvent(with:kind,location:local,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
            windowNumber:panel.windowNumber,context:nil,eventNumber:1,clickCount:count,pressure:1)!
        panel.sendEvent(e)
    }
    func pull(_ amount:CGFloat,_ count:Int=1){
        var p=NSPoint(x:panel.frame.midX,y:panel.frame.minY+6)
        mouse(.leftMouseDown,p,count)
        if amount != 0 {p.y-=amount;mouse(.leftMouseDragged,p,count)}
        mouse(.leftMouseUp,p,count)
    }
    let standard=panel.frame
    let bolt=key("strobe",in:panel), fx=key("fx",in:panel)
    precondition(!bolt.isHidden && bolt.isEnabled && bolt.frame.minX>fx.frame.maxX)
    precondition(bolt.frame.maxX<=panel.contentView!.bounds.width && bolt.frame.midY==fx.frame.midY)
    precondition(bolt.title.isEmpty && bolt.toolTip=="开启爆闪")
    precondition(!panel.canBecomeKey && !panel.canBecomeMain && labels(panel)==["Now","Line 1"])
    let zoom=key("zoom",in:panel)
    zoom.performClick(nil)
    precondition(panel.frame.width>standard.width && abs(panel.frame.maxY-standard.maxY)<1)
    let center=zoom.convert(NSPoint(x:zoom.bounds.midX,y:zoom.bounds.midY),to:nil)
    precondition(panel.contentView?.hitTest(center)===zoom,"Scaled button missed its hit target")
    pull(95)
    precondition(labels(panel)==["Now","Line 1","Line 2","Line 3","Line 4"])
    let large=panel.frame
    panel.update(state)
    precondition(panel.frame==large && abs(large.maxY-standard.maxY)<1)
    let reopened=MiniConsole(resources:source,defaults:defaults)
    reopened.update(state)
    precondition(reopened.frame.size==large.size && labels(reopened)==labels(panel))
    pull(-32)
    precondition(labels(panel).count==4)
    zoom.performClick(nil)
    precondition(panel.frame.width==standard.width && labels(panel).count==4)
    pull(3000)
    precondition(labels(panel).count<=12 && labels(panel).count>=5)
    precondition(key("line",in:panel).frame.maxY < key("delay",in:panel).frame.minY)
    pull(0,2)
    precondition(panel.frame.size==standard.size && labels(panel).count==2)
    print("PASS Mini with two cues, zoom, hit testing, vertical resizing, saved size and double-click reset")
}

final class Harness: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    var controller: WKWebView!
    func send(_ n:String,_ d:[String:Any]){
       controller.callAsyncJavaScript("receive(channel,d)",arguments:["channel":n,"d":d],in:nil,in:.page){ res in
         if case .failure(let error)=res { print(error);exit(1) }
       }
    }
    var stage: WKWebView!
    var monitorFrame:WKFrameInfo?
    var miniValue = [String:Any]()
    lazy var panel:MiniConsole = {
        let p = MiniConsole(resources: source)
        p.action = { [weak self] in self?.send("miniAction",$0) }
        p.restore = { [weak self] in self?.controller.evaluateJavaScript("receive('miniVisible',false)") }
        return p
    }()

    var saved = #"{"online":false,"artwork":false,"fx":false}"#
    func view(_ w: Int, _ h: Int) -> WKWebView {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .nonPersistent()
        if #available(macOS 14.0, *) { c.preferences.inactiveSchedulingPolicy = .none }
        let cc = c.userContentController
        cc.add(self, name:"stage")
        cc.add(self, name:"result")
        cc.addUserScript(WKUserScript(source:"if(parent!==window)webkit.messageHandlers.result.postMessage('monitor-frame')",injectionTime:.atDocumentEnd,forMainFrameOnly:false))
        cc.addUserScript(WKUserScript(source:"window.addEventListener('error',e=>webkit.messageHandlers.result.postMessage('ERR '+e.message+' '+e.filename+':'+e.lineno))", injectionTime:.atDocumentStart, forMainFrameOnly:false))
        return WKWebView(frame:NSMakeRect(0,0,CGFloat(w),CGFloat(h)),configuration:c)
    }
    func run() {
        stage = view(640,360)
        controller = view(925,620)
        stage.navigationDelegate = self
        stage.loadFileURL(source.appendingPathComponent("stage.html"),allowingReadAccessTo:source)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        controller.loadFileURL(source.appendingPathComponent("index.html"),allowingReadAccessTo:source)
    }
    func stagePreview(_ id:Int){
        guard let monitorFrame else {reply(id,false);return}
        controller.callAsyncJavaScript(sample,arguments:[:],in:monitorFrame,in:.page){ result in
           switch result{case .success(let v):self.reply(id,v);case .failure(let err):print(err);self.reply(id,false)}
        }
    }
    func reply(_ id: Int, _ value: Any) {
        controller.callAsyncJavaScript("receive('answer',[id,value])",arguments:["id":id,"value":value],in:nil,in:.page,completionHandler:nil)
    }
    func userContentController(_ cc: WKUserContentController, didReceive m: WKScriptMessage) {
        if m.name=="result",let text=m.body as? String {
            if text=="monitor-frame" && m.webView===controller{monitorFrame=m.frameInfo;return}
            print(text);fflush(stdout)
            if text.hasPrefix("ERR") { exit(1) }
            return
        }
        guard m.webView===controller, let payload=m.body as? [String:Any], let cmd=payload["cmd"] as? String else {return}
        if cmd=="miniState",let state=payload["state"] as? [String:Any] {
            miniValue=state;panel.update(state)
        } else if cmd=="mini" {
            controller.evaluateJavaScript("receive('miniVisible',true)")
        } else if cmd=="guideFinished"{ print("guide dismissed") }
        else if cmd=="broadcast",let packet=payload["value"] as? [String:Any] {
            stage.callAsyncJavaScript("receive('sync',packet)",arguments:["packet":packet],in:nil,in:.page) { result in
                if case .failure(let error)=result {print("Stage failed",error);exit(1)}
            }
        } else if cmd=="ready" {
            let _ = Timer.scheduledTimer(withTimeInterval:1.0/30.0,repeats:true){ [weak self] _ in
               self?.controller.evaluateJavaScript("receive('tick',true)",completionHandler:nil)
            }
            controller.callAsyncJavaScript(exercise,arguments:[:],in:nil,in:.page) { result in
                switch result {
                case .failure(let error): print("FAIL",error);exit(1)
                case .success(let value): print(value as? String ?? "No report");exit((value as? String)?.hasPrefix("PASS")==true ? 0 : 1)
                }
            }
        } else if let id=payload["id"] as? Int {
            switch cmd {
            case "miniSnapshot":
                reply(id,miniValue)
            case "miniClick":
                let key=payload["key"] as! String
                if let b=panel.contentView!.subviews.first(where:{$0.identifier?.rawValue==key}) as? NSButton,b.isEnabled && !b.isHidden {
                    b.performClick(nil)
                    reply(id,true)
                }else{reply(id,false)}
            case "inspectPreview":
                stagePreview(id)
            case "outputVisibility":
                let open=payload["open"] as? Bool == true
                stage.callAsyncJavaScript("window.receive('stageOpen', open)",arguments:["open":open],in:nil,in:.page) { result in
                    if case .failure(let error)=result { print("FAIL",error);exit(1) }
                    self.reply(id,true)
                }
            case "inspectStage":
                stage.callAsyncJavaScript(sample,arguments:[:],in:nil,in:.page) { result in
                    switch result {
                    case .success(let rendered): self.reply(id,rendered)
                    case .failure(let error): print("Inspect failed",error);exit(1)
                    }
                }
            case "pref":
                if let text=payload["value"] as? String {saved=text}
                reply(id,saved)
            case "fonts": reply(id,[String:String]())
            default: reply(id,false)
            }
        }
    }
}
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
miniLayoutChecks()
let qa=Harness()
qa.run()
DispatchQueue.main.asyncAfter(deadline:.now()+100){print("Test timeout");exit(3)}
app.run()
