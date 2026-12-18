// Run from the repository root with swift tests/CJK.swift [app or resource folder].
// Only isolated, nonpersistent WKWebViews are used. No installed fonts are modified.
import AppKit
import WebKit
import CoreText

let here = URL(fileURLWithPath:FileManager.default.currentDirectoryPath)
let tests = here.appendingPathComponent("tests")
let script = try String(contentsOf:tests.appendingPathComponent("CJK.js"),encoding:.utf8)
let input = CommandLine.arguments.count > 1 ? URL(fileURLWithPath:CommandLine.arguments[1]) : here.appendingPathComponent("src")
let assets = input.pathExtension == "app" ? input.appendingPathComponent("Contents/Resources") : input

// Check actual OTF cmap entries independently of macOS font fallback.
let sample = "繁體廣東話聽講臺灣燈籠髮麵響緊點解咁愛睇歌聲冇嘢喎佢哋嚟喺啲嘅咗啱唔噉攞靚嘈揾搵聽轉曬燈腳"
for file in ["NotoSansCJKtc-Bold.otf","NotoSerifCJKtc-SemiBold.otf"] {
    guard let provider=CGDataProvider(url:assets.appendingPathComponent(file) as CFURL),let font=CGFont(provider)
        else { print("FAIL missing or invalid font",file); exit(1) }
    let ct=CTFontCreateWithGraphicsFont(font,64,nil,nil)
    let units=Array(sample.utf16)
    var glyphs=[CGGlyph](repeating:0,count:units.count)
    if !CTFontGetGlyphsForCharacters(ct,units,&glyphs,units.count) {
        let absent=zip(units,glyphs).compactMap { $0.1==0 ? $0.0 : nil }
        print("FAIL missing glyphs",file,String(decoding:absent,as:UTF16.self));exit(1)
    }
    print("PASS OTF",CTFontCopyPostScriptName(ct),glyphs.count,"sample glyphs")
}
class Check:NSObject, WKScriptMessageHandler {
    var views=[WKWebView]()
    var roles=Set<String>()
    func run(_ page:String){
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if #available(macOS 14.0, *) {config.preferences.inactiveSchedulingPolicy = .none}
        config.userContentController.add(self,name:"stage")
        config.userContentController.add(self,name:"cjkTest")
        config.userContentController.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentEnd,forMainFrameOnly:false))
        let web=WKWebView(frame:NSMakeRect(0,0,1280,720),configuration:config)
        views.append(web)
        web.loadFileURL(assets.appendingPathComponent(page),allowingReadAccessTo:assets)
    }
    func userContentController(_ controller:WKUserContentController,didReceive msg:WKScriptMessage){
        guard msg.name=="cjkTest",let data=msg.body as? [String:Any],let role=data["role"] as? String else {return}
        let ok=data["ok"] as? Bool == true
        print(ok ? "PASS" : "FAIL",role,data["message"] as? String ?? "")
        fflush(stdout)
        if !ok {exit(1)}
        roles.insert(role)
        if roles==["monitor","stage"] {exit(0)}
    }
}
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
let check=Check()
check.run("index.html")
check.run("stage.html")
DispatchQueue.main.asyncAfter(deadline:.now()+35){print("timeout");exit(1)}
app.run()
