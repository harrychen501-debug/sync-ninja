// From the repository root: swift tests/LyricTiming.swift [path/to/SYNC NINJA.app]
// The private views never create or show a window or connect to djay.
import AppKit
import WebKit

let url = URL(fileURLWithPath: #filePath).standardizedFileURL.deletingLastPathComponent()
let input = CommandLine.arguments.count > 1
    ? URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL
    : url.deletingLastPathComponent().appendingPathComponent("src")
let resources = input.pathExtension == "app" ? input.appendingPathComponent("Contents/Resources") : input
let stage = resources.appendingPathComponent("stage.html")
let parser = try String(contentsOf: resources.appendingPathComponent("lyrics.js"), encoding: .utf8)
let check = try String(contentsOf: url.appendingPathComponent("LyricTiming.js"), encoding: .utf8)
guard FileManager.default.fileExists(atPath: stage.path) else { print("Missing", stage.path); exit(1) }

class Check: NSObject, WKScriptMessageHandler {
    var pending = Set(["stage","monitor"])
    var views: [WKWebView] = []
    var failed = false
    func run(_ monitor: Bool) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none }
        let bridge = config.userContentController
        bridge.add(self, name: "stage")
        bridge.add(self, name: "verseTiming")
        let source = "if (location.pathname.endsWith('/stage.html')) {\n" + parser + "\n}"
        bridge.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
        bridge.addUserScript(WKUserScript(source: check, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
        let web = WKWebView(frame: NSMakeRect(0,0,1280,720), configuration: config)
        views.append(web)
        // Load the real iframe; the native bridge ignores all controller requests.
        let page = monitor ? resources.appendingPathComponent("index.html") : stage
        web.loadFileURL(page, allowingReadAccessTo: resources)
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "verseTiming", let result = message.body as? [String:Any],
              let role = result["role"] as? String, let summary = result["summary"] as? String,
              pending.remove(role) != nil else { return }
        print(role, summary)
        if result["ok"] as? Bool != true { failed = true }
        if pending.isEmpty { exit(failed ? 1 : 0) }
    }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let checkViews = Check()
checkViews.run(false)
checkViews.run(true)
DispatchQueue.main.asyncAfter(deadline:.now()+20) {
    print("No result from", checkViews.pending)
    exit(1)
}
app.run()
