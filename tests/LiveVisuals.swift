// Offline WKWebView checks. Only a stub answers the page's native messages.
// No DJ connection, Bluetooth manager, user library, or stored settings.
import AppKit
import WebKit
let directory = URL(fileURLWithPath: #filePath).standardizedFileURL.deletingLastPathComponent()
let supplied = CommandLine.arguments.count > 1 ? URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL :
    directory.deletingLastPathComponent().appendingPathComponent("src")
let resources = supplied.pathExtension=="app" ? supplied.appendingPathComponent("Contents/Resources") : supplied

final class LiveCheck: NSObject, WKScriptMessageHandler {
    var view: WKWebView!
    var checks = [("desk",925,620), ("monitor",1280,720), ("stage",1280,720),
                  ("narrow",510,300), ("portrait",720,1080)]
    var name = ""
    var started = false
    func next() {
        if let view {
            let cc=view.configuration.userContentController
            cc.removeAllScriptMessageHandlers()
            view.stopLoading()
        }
        guard !checks.isEmpty else {exit(0)}
        let item=checks.removeFirst()
        name=item.0;started=false
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if #available(macOS 14.0, *) {config.preferences.inactiveSchedulingPolicy = .none}
        let cc=config.userContentController
        cc.add(self, name:"stage")
        cc.add(self, name:"result")
        let catchErrors="addEventListener('error',e=>webkit.messageHandlers.result.postMessage('FAIL '+e.message+' '+e.filename+' '+e.lineno))"
        cc.addUserScript(WKUserScript(source:catchErrors,injectionTime:.atDocumentStart,forMainFrameOnly:false))
        if name != "desk" {
            let js=try! String(contentsOf:directory.appendingPathComponent("Kinetic.js"),encoding:.utf8)
            cc.addUserScript(WKUserScript(source:js,injectionTime:.atDocumentEnd,forMainFrameOnly:false))
        }
        view = WKWebView(frame:NSMakeRect(0,0,CGFloat(item.1),CGFloat(item.2)),configuration:config)
        let page=["desk","monitor"].contains(name) ? "index.html":"stage.html"
        view.loadFileURL(resources.appendingPathComponent(page),allowingReadAccessTo:resources)
    }
    func report(_ message:String) {
        print(name,message);fflush(stdout)
        guard message.hasPrefix("PASS") else {exit(1)}
        DispatchQueue.main.async {self.next()}
    }
    func userContentController(_ controller:WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === view else{return}
        if message.name=="result",let s=message.body as? String {report(s);return}
        guard name=="desk",message.frameInfo.isMainFrame,
              let args=message.body as? [String:Any],let cmd=args["cmd"] as? String else{return}
        if cmd=="glow" {
            guard args["op"] as? String=="status" else{report("FAIL unexpected native request");return}
        }
        if cmd=="ready" && !started {
            started=true
            let code=try! String(contentsOf:directory.appendingPathComponent("GlowPanel.js"),encoding:.utf8)
            view.callAsyncJavaScript(code,arguments:[:],in:nil,in:.page){result in
                switch result{
                case .success(let text):self.report(text as? String ?? "FAIL missing result")
                case .failure(let error):self.report("FAIL "+String(describing:error))
                }
            }
        }
        guard let id=args["id"] as? Int else{return}
        var result:Any=false
        switch cmd {
        case "pref": result = #"{"online":false,"artwork":false,"lang":"zh","fx":true,"glow":{"direction":"bad","gain":200,"active":true,"ink":[]},"lyricFX":"kinetic"}"#
        case "fonts":result=[String:String]()
        case "branding":result=["active":false,"allowed":true,"checked":true,"logos":[],"libraryVersion":0,"revision":0]
        default:break
        }
        view.callAsyncJavaScript("receive('answer',[id,value])",arguments:["id":id,"value":result],in:nil,in:.page){_ in}
    }
}
let application=NSApplication.shared
application.setActivationPolicy(.prohibited)
let check=LiveCheck()
check.next()
DispatchQueue.main.asyncAfter(deadline:.now()+100){ print("FAIL timeout",check.name);exit(1) }
application.run()
