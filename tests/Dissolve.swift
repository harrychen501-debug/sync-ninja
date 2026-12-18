// Integration smoke check in a private WKWebView. Run from the repository root.
import AppKit
import WebKit

let here = URL(fileURLWithPath:FileManager.default.currentDirectoryPath)
let dir = here.appendingPathComponent("tests")
let script = try String(contentsOf:dir.appendingPathComponent("Dissolve.js"),encoding:.utf8)
let input = CommandLine.arguments.count > 1 ? URL(fileURLWithPath:CommandLine.arguments[1]) : here.appendingPathComponent("src")
let assets = input.pathExtension == "app" ? input.appendingPathComponent("Contents/Resources") : input
class Check:NSObject, WKScriptMessageHandler {
    var views=[WKWebView]()
    var ok=0
    func run(_ page: String) {
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if #available(macOS 14.0, *) {config.preferences.inactiveSchedulingPolicy = .none}
        config.userContentController.add(self,name:"stage")
        config.userContentController.add(self,name:"dissolveTest")
        config.userContentController.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentEnd,forMainFrameOnly:false))
        let web=WKWebView(frame:NSMakeRect(0,0,1280,720),configuration:config)
        views.append(web)
        web.loadFileURL(assets.appendingPathComponent(page),allowingReadAccessTo:assets)
    }
    func userContentController(_ controller:WKUserContentController,didReceive msg:WKScriptMessage) {
        guard msg.name=="dissolveTest" else {return}
        if (msg.body as? String)=="pixel",let web=msg.webView {
            // Read the raw channels written by WebKit. Don't apply the
            // snapshot's display profile a second time. A CSS property
            // check alone would miss a disabled blend or a black underlay.
            let config=WKSnapshotConfiguration()
            config.rect=NSMakeRect(80,80,32,32)
            config.afterScreenUpdates=true
            web.takeSnapshot(with:config){ image,error in
                guard let data=image?.tiffRepresentation, let bitmap=NSBitmapImageRep(data:data),
                      let color=bitmap.colorAt(x:bitmap.pixelsWide/2,y:bitmap.pixelsHigh/2) else {
                    print("Snapshot failed",String(describing:error));exit(1)
                }
                let rgb=[color.redComponent,color.greenComponent,color.blueComponent].map{Int(($0*255).rounded())}
                web.callAsyncJavaScript("window.samplePixel(rgb)",arguments:["rgb":rgb],in:nil,in:.page) { result in
                    if case .failure(let error)=result {print(error);exit(1)}
                }
            }
            return
        }
        print(msg.body)
        guard (msg.body as? String)?.hasPrefix("PASS")==true else {exit(1)}
        ok+=1
        if ok==2 {exit(0)}
    }
}
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
let check=Check()
check.run("index.html")
check.run("stage.html")
DispatchQueue.main.asyncAfter(deadline:.now()+60){print("timeout");exit(1)}
app.run()
