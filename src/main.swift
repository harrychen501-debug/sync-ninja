import AppKit
import AVFoundation
import ImageIO
import WebKit
import UniformTypeIdentifiers
import CryptoKit


final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var window:NSWindow!
    var view:WKWebView!
    var stage: NSWindow!
    var stageView: WKWebView!
    private var mini:MiniConsole?
    private var miniMode=false
    private var miniAfterExit=false
    private var tick: DispatchSourceTimer?
    private var lightingClock=false
    private var glowClock=false
    private lazy var glow = GlowCoordinator { [weak self] state in self?.send("glowState", state) }
    @objc private func sleepGlow(_ notice: Notification) { glow.disconnect() }
    @objc private func wakeGlow(_ notice: Notification) { if controlReady { glow.resume() } }
    private var controlReady = false
    private var controlPage = 0
    private var tickInFlight = false
    private var mediaSerial = 0
    private var mediaTokens = [Int: Int]()
    private var stageReady = false
    private var decksPlaying = false
#if BRANDING_PRO
    private lazy var branding = BrandingBridge()
#endif
    private lazy var updates = AppUpdates(performing: { [weak self] in
        guard let self else { return true }
        return self.decksPlaying || self.stage.isVisible || self.player?.isPlaying == true
    }, publish: { [weak self] state in
        self?.send("updateStatus", state)
    })
    private var fullTransition = false
    private var afterExit: (() -> Void)?
    var player: AVAudioPlayer?
    var localURL: URL?
    var lastPlayerTime = -1.0, lastPlayerRunning=false
    let media=LocalMedia()
    private lazy var vocals = VocalAnalysis { [weak self] result in self?.send("voice", result) }
    func resolveVoiceSource(_ serial: Int, url: URL, fingerprint: String) {
        guard let token = mediaTokens[serial] else { return }
        vocals.register(token, url: url, fingerprint: fingerprint)
    }
    let seratoSource=SeratoSource()
    var zh = UserDefaults.standard.string(forKey:"interfaceLanguage") != "en"
    let listeningPort:UInt16 = 10000
    private lazy var djay = DjayLink(port: listeningPort, status: { [weak self] error in
        if let error { self?.send("error", error) }
        else { self?.send("oscListening", true) }
    }, deliver: { [weak self] rows, done in
        self?.send("osc", rows, completion: done)
    })
    var cooldown:[String:Date] = [:]
    var cache:URL { support.appendingPathComponent("Lyrics") }
    let legacyCache = FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("local.syncninja.stage/lyrics-v1")
    let session: URLSession = {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 7
        cfg.timeoutIntervalForResource = 12
        cfg.httpMaximumConnectionsPerHost = 3
        cfg.httpShouldSetCookies = false
        cfg.urlCache = nil
        return URLSession(configuration:cfg)
    }()
    func applicationDidFinishLaunching(_ note: Notification) {
        // Capture the initial one-shot track information during WebKit startup.
        djay.start()
        NSApp.appearance = NSAppearance(named: .darkAqua)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(sleepGlow(_:)),
            name: NSWorkspace.willSleepNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(wakeGlow(_:)),
            name: NSWorkspace.didWakeNotification, object: nil)
        setupMenus()
        let frames = initialFrames()
        (window, view) = makeWindow(title: "SYNC NINJA · Control", frame: frames.0,
                                    minSize: NSSize(width: 925, height: 620))
        (stage, stageView) = makeWindow(title: "SYNC NINJA · Stage", frame: frames.1,
                                        minSize: NSSize(width: 510, height: 300))
        let root = Bundle.main.resourceURL!
        view.loadFileURL(root.appendingPathComponent("index.html"), allowingReadAccessTo: root)
        stageView.loadFileURL(root.appendingPathComponent("stage.html"), allowingReadAccessTo: root)
        if NSScreen.screens.count > 1 { stage.orderFront(nil) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        // WebKit can pause requestAnimationFrame when only the stage is visible.
        let clock = DispatchSource.makeTimerSource(queue: .main)
        clock.schedule(deadline: .now(), repeating: .nanoseconds(33_333_333), leeway: .milliseconds(2))
        clock.setEventHandler { [weak self] in
            guard let self, self.controlReady else { return }
            self.playerState()
            guard !self.tickInFlight else { return }
            if !self.window.isVisible || self.window.isMiniaturized ||
                !self.window.occlusionState.contains(.visible) {
                self.tickInFlight = true
                let page = self.controlPage
                self.send("tick", true) { [weak self] in
                    if self?.controlPage == page { self?.tickInFlight = false }
                }
            }
        }
        tick = clock
        clock.activate()
    }

    private func setupMenus() {
        let main = NSMenu()
        let appMenu = NSMenu(title: "SYNC NINJA")
        let file = NSMenu(title: zh ? "文件" : "File")
        file.addItem(withTitle: zh ? "打开歌曲…" : "Open song…", action:#selector(openSong), keyEquivalent:"o").target=self
        file.addItem(withTitle: zh ? "查找或导入歌词…" : "Find or import lyrics…", action:#selector(findLyrics), keyEquivalent:"l").target=self
        let edit = NSMenu(title: zh ? "编辑" : "Edit")
        let display = NSMenu(title: zh ? "窗口" : "Window")
        for menu in [appMenu, file, edit, display] {
            let item = NSMenuItem()
            item.submenu = menu
            main.addItem(item)
        }
        appMenu.addItem(withTitle: zh ? "关于 SYNC NINJA" : "About SYNC NINJA", action: #selector(showAbout), keyEquivalent: "").target=self
        appMenu.addItem(withTitle: zh ? "检查更新…" : "Check for Updates…", action: #selector(checkUpdates), keyEquivalent: "").target=self
        appMenu.addItem(withTitle: zh ? "设置…" : "Settings…", action:#selector(settings), keyEquivalent:",").target=self
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: zh ? "隐藏 SYNC NINJA" : "Hide SYNC NINJA", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: zh ? "退出 SYNC NINJA" : "Quit SYNC NINJA", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        for (title, selector, key) in [(zh ? "撤销" : "Undo","undo:","z"),(zh ? "剪切" : "Cut","cut:","x"),(zh ? "拷贝" : "Copy","copy:","c"),(zh ? "粘贴" : "Paste","paste:","v"),(zh ? "全选" : "Select All","selectAll:","a")] {
            edit.addItem(withTitle: title, action: Selector(selector), keyEquivalent: key)
        }
        display.addItem(withTitle: zh ? "显示控制台" : "Show Control", action: #selector(showControl), keyEquivalent: "1").target = self
        display.addItem(withTitle: zh ? "显示舞台" : "Show Stage", action: #selector(showStage), keyEquivalent: "2").target = self
        display.addItem(withTitle: zh ? "切换浮窗" : "Toggle Mini", action:#selector(toggleMini), keyEquivalent:"3").target=self
        let full = display.addItem(withTitle: zh ? "切换舞台全屏" : "Toggle Stage Full Screen", action: #selector(toggleFull), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.control, .command]
        full.target = self
        display.addItem(.separator())
        display.addItem(withTitle: zh ? "最小化" : "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        display.addItem(withTitle: zh ? "关闭窗口" : "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.mainMenu = main
    }

    private var releaseVersion:String {
        Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? ""
    }
    private var developerName:String {
        Bundle.main.object(forInfoDictionaryKey:"SyncNinjaDeveloper") as? String ?? "DJ LOOP CHOKE"
    }
    @objc private func showAbout() {
        let paragraph=NSMutableParagraphStyle()
        paragraph.alignment = .center
        let credit=NSMutableAttributedString(string:zh ? "开发者 " : "Developed by ",
            attributes:[.font:NSFont.systemFont(ofSize:12),.foregroundColor:NSColor.secondaryLabelColor,.paragraphStyle:paragraph])
        credit.append(NSAttributedString(string:developerName,attributes:[.font:NSFont.systemFont(ofSize:12,weight:.semibold),
            .foregroundColor:NSColor.labelColor,.paragraphStyle:paragraph]))
        NSApp.orderFrontStandardAboutPanel(options:[.applicationName:"SYNC NINJA",
            .applicationVersion:releaseVersion,.credits:credit])
    }

    @objc func openSong() { showControl();send("menu","openSong") }
    @objc func findLyrics() { showControl();send("menu","find") }
    @objc func checkUpdates() {
        showControl()
        send("updatePanel", true)
        updates.check()
    }
    @objc func settings() { showControl();send("menu","prefs") }
    private func initialFrames() -> (NSRect,NSRect) {
        let screens = NSScreen.screens
        let primary = screens.first { screen in
            guard let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return false }
            return CGDisplayIsBuiltin(id.uint32Value) != 0
        } ?? NSScreen.main ?? screens.first
        let area = primary?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width=max(925,min(1280,area.width-44,(area.height-30)*1.64))
        let height=max(620,min(area.height-28,width*0.636))
        let ctl=NSRect(x:area.midX-width/2,y:area.midY-height/2,width:width,height:height)
        return (ctl.integral,stageFrame(in:screens.first(where:{$0 !== primary})?.visibleFrame ?? area))
    }

    private func stageFrame(in area: NSRect) -> NSRect {
        let width = max(610, min(area.width * 0.92, area.height * 0.90 * 16/9))
        let height = width * 9/16
        return NSRect(x: area.midX - width / 2, y: area.midY - height / 2,
                      width: width, height: height).integral
    }

    private func makeWindow(title: String, frame: NSRect, minSize: NSSize) -> (NSWindow, WKWebView) {
        let w = PresentationWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                         backing: .buffered, defer: false)
        w.isStage = (window != nil)
        if w.isStage { w.onStageDoubleClick = { [weak self] in self?.toggleFull() } }
        w.title = title
        w.titleVisibility = .hidden
        w.titlebarAppearsTransparent = true
        w.titlebarSeparatorStyle = .none
        w.backgroundColor = NSColor(calibratedWhite: 0.075, alpha: 1)
        w.contentMinSize = minSize
        w.isReleasedWhenClosed = false
        w.collectionBehavior = [.fullScreenPrimary]
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none }
        config.userContentController.add(self, name: "stage")
        let web = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: config)
        web.underPageBackgroundColor = w.backgroundColor
        web.navigationDelegate = self
        w.contentView = web
        w.setFrame(frame, display: false)
        w.delegate = self
        return (w, web)
    }

    private var stageOpen: Bool { stage.isVisible && !stage.isMiniaturized }
    private var stageFull: Bool { stage.styleMask.contains(.fullScreen) }

    private func reportStage() {
        guard controlReady, stage != nil else { return }
        let screen = NSScreen.screens.firstIndex(where: { $0 == stage.screen }) ?? 0
        send("stageState", ["open": stageOpen, "full": stageFull, "screen": screen] as [String: Any])
        if stageReady { send("stageOpen", stageOpen, to: stageView) }
    }

    // Mini hides the controller, so requestAnimationFrame may be suspended.
    // Match the output display while there is a live lighting transport.
    private func setLightingClock(_ active: Bool) {
        lightingClock=active
        let fast = active || glowClock
        let hz=fast ? max(60,(stage.screen ?? window.screen)?.maximumFramesPerSecond ?? 60) : 30
        tick?.schedule(deadline:.now(),repeating:.nanoseconds(1_000_000_000/hz),leeway:.milliseconds(fast ? 1:2))
    }
    @objc private func toggleMini() {
        guard controlReady,window.attachedSheet==nil,!miniAfterExit else{return}
        if miniMode {showControl();return}
        if window.styleMask.contains(.fullScreen) {
            miniAfterExit=true
            window.toggleFullScreen(nil)
            return
        }
        if mini==nil,let resources=Bundle.main.resourceURL {
            let panel=MiniConsole(resources:resources)
            panel.action = { [weak self] event in
                guard let self,self.miniMode,self.controlReady else{return}
                self.send("miniAction",event)
            }
            panel.restore = { [weak self] in self?.showControl() }
            mini=panel
        }
        guard let mini else{return}
        miniMode=true
        mini.present(near:window.screen,avoiding:stageOpen ? stage.screen:nil)
        send("miniVisible",true)
        // The hidden controller still receives display ticks and all source
        // events. Never reparent or restart either WebView during this switch.
        window.orderOut(nil)
    }
    @objc private func showControl() {
        miniAfterExit=false
        if miniMode {
            miniMode=false
            mini?.remember()
            mini?.orderOut(nil)
            send("miniVisible",false)
            NSApp.activate(ignoringOtherApps:true)
        }
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
    }

    @objc private func showStage() {
        let wasOpen = stageOpen
        if stage.isMiniaturized { stage.deminiaturize(nil) }
        stage.makeKeyAndOrderFront(nil)
        reportStage()
        if !wasOpen && stageReady { send("stageReady", true) }
    }

    @objc private func toggleFull() {
        guard !fullTransition else { return }
        showStage()
        stage.toggleFullScreen(nil)
    }

    private func toggleStage() {
        guard !fullTransition else { return }
        if !stageOpen { showStage(); return }
        if stageFull {
            afterExit = { [weak self] in self?.toggleStage() }
            stage.toggleFullScreen(nil)
        } else {
            stage.orderOut(nil)
            reportStage()
        }
    }

    private func moveStage(to screen: NSScreen) {
        guard !fullTransition else { return }
        if stage.screen == screen { showStage(); return }
        if stageFull {
            afterExit = { [weak self] in
                guard let self, NSScreen.screens.contains(screen) else { return }
                self.moveStage(to: screen)
                DispatchQueue.main.async { self.toggleFull() }
            }
            stage.toggleFullScreen(nil)
            return
        }
        showStage()
        stage.setFrame(stageFrame(in: screen.visibleFrame), display: true)
        reportStage()
    }

    func windowWillEnterFullScreen(_ notification: Notification) {
        if notification.object as? NSWindow === stage { fullTransition = true }
    }
    func windowWillExitFullScreen(_ notification: Notification) {
        if notification.object as? NSWindow === stage { fullTransition = true }
    }
    func windowDidEnterFullScreen(_ notification: Notification) {
        guard notification.object as? NSWindow === stage else { return }
        fullTransition = false
        send("fullscreen", true, to: stageView)
        reportStage()
    }
    func windowDidExitFullScreen(_ notification: Notification) {
        if notification.object as? NSWindow === window, miniAfterExit {
            miniAfterExit=false
            DispatchQueue.main.async { [weak self] in self?.toggleMini() }
            return
        }
        guard notification.object as? NSWindow === stage else { return }
        fullTransition = false
        send("fullscreen", false, to: stageView)
        reportStage()
        if let action = afterExit { afterExit = nil; DispatchQueue.main.async { action() } }
    }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) {
        if window === stage { afterExit = nil; fullTransition = false; reportStage() }
    }
    func windowDidFailToExitFullScreen(_ window: NSWindow) {
        if window === self.window {miniAfterExit=false}
        if window === stage { afterExit = nil; fullTransition = false; reportStage() }
    }
    func windowDidChangeScreen(_ notification: Notification) {
        if lightingClock || glowClock {setLightingClock(lightingClock)}
        reportStage()
    }
    func applicationDidChangeScreenParameters(_ notification: Notification) {
        if miniMode {mini?.keepOnScreen()}
        reportStage()
    }
    func windowDidMiniaturize(_ notification: Notification) { reportStage() }
    func windowDidDeminiaturize(_ notification: Notification) { reportStage() }
    func windowWillClose(_ notification: Notification) {
        DispatchQueue.main.async { [weak self] in self?.reportStage() }
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showControl()
        return false
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !miniMode }
    func applicationWillTerminate(_ note: Notification) { if miniMode {mini?.remember()}; glow.disconnect(notify: false); tick?.cancel(); djay.stop(); seratoSource.stop() }

    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let file = w === stageView || action.targetFrame?.isMainFrame == false ? "stage.html" : "index.html"
        let target = Bundle.main.resourceURL?.appendingPathComponent(file).standardizedFileURL
        decisionHandler(action.request.url?.standardizedFileURL == target ? .allow : .cancel)
    }
    private func detachController() {
        glow.disconnect(notify: false)
        if lightingClock || glowClock { glowClock = false; setLightingClock(false) }
        controlReady = false
        controlPage &+= 1
        tickInFlight = false
        mediaTokens.removeAll()
        vocals.reset()
        djay.detach()
        player?.pause()
        seratoSource.stop()
    }
    func webView(_ w: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if w === view && controlReady { detachController() }
        if w === stageView { stageReady = false }
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        if w === view { detachController() }
        if w === stageView { stageReady = false }
        if w.reload() == nil, let root = Bundle.main.resourceURL {
            let file = w === stageView ? "stage.html" : "index.html"
            w.loadFileURL(root.appendingPathComponent(file), allowingReadAccessTo: root)
        }
    }

    func send(_ event: String, _ value: Any, to target: WKWebView? = nil, completion: (() -> Void)? = nil) {
        var payload = value
        if event == "media" {
            // Each controller starts its JS request IDs at one. A previous
            // process may finish decoding a cover after its replacement.
            guard var result = value as? [String: Any], let id = result["token"] as? Int,
                  let token = mediaTokens[id] else { return }
            if result["done"] as? Bool == true { mediaTokens[id] = nil }
            result["token"] = token
            payload = result
        }
        // WKWebView transports structured JSON values without interpolating
        // metadata, lyrics or file contents into executable JavaScript.
        (target ?? view).callAsyncJavaScript("window.receive?.(eventName, payload)",
            arguments: ["eventName": event, "payload": payload], in: nil, in: .page,
            completionHandler: completion.map { done in { @MainActor @Sendable _ in done() } })
    }

    private static func scaledBackground(_ url: URL,edge:Int = 1600) -> String? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: edge,
            kCGImageSourceShouldCacheImmediately: true
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        let result = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(result, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.86] as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        if result.length>5_900_000 && edge>1600 {return scaledBackground(url)}
        return "data:image/jpeg;base64," + result.base64EncodedString()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let source = message.webView,
              let d = message.body as? [String: Any], let cmd = d["cmd"] as? String else { return }
        if source !== view && !["stageReady","blackout","full","toggleLyrics","toggleHold"].contains(cmd) { return }
        let id = d["id"] as? Int ?? 0, page = controlPage
        func answer(_ result: Any) {
            guard self.controlPage == page else { return }
            self.send("answer", [id, result], to: source)
        }
        switch cmd {
#if BRANDING_PRO
        case "branding":
            guard source === view else { return }
            branding.handle(d,window:window,zh:zh,answer:answer)
#endif
        case "glow":
            if source === view { glow.handle(d) }
        case "about":showAbout()
        case "updateAction": updates.perform(d["action"] as? String ?? "")
        case "updateState": updates.refresh()
        case "playState": decksPlaying = d["playing"] as? Bool ?? false
        case "glowClock":
            if source === view {
                glowClock = d["active"] as? Bool == true
                setLightingClock(lightingClock)
            }
        case "lightingClock":
            if source === view {setLightingClock(d["active"] as? Bool == true)}
        case "mini":toggleMini()
        case "miniFind":if miniMode { findLyrics() }
        case "miniState":
            if miniMode,let state=d["state"] as? [String:Any] { mini?.update(state) }
        case "toggleLyrics":
            if source === stageView { send("toggleLyrics", true) }
        case "toggleHold":
            if source === stageView { send("toggleHold", true) }
        case "blackout":
            if source === stageView { send("blackout", true) }
        case "stageReady":
            guard source === stageView else { return }
            stageReady = true
            if controlReady { send("stageReady", true); reportStage() }
        case "broadcast":
            guard source === view, let value = d["value"] else { return }
            send("sync", value, to: stageView)
        case "ready", "restart":
            guard source === view else { return }
            controlReady = true
            if cmd == "restart" { djay.restart() } else {
                djay.ready()
                glow.resume()
                send("startup", ["developer":developerName,"version":releaseVersion,"guide":!UserDefaults.standard.bool(forKey:"ConnectionGuideSeen"),
                                 "serato":UserDefaults.standard.bool(forKey:"UseSeratoRemote")])
            }
            if miniMode {send("miniVisible",true)}
            reportStage()
            if stageReady { send("stageReady", true) }
        case "djayNowPlaying":
            guard source === view else { return }
            DispatchQueue.global(qos: .utility).async {
                let track = DjayNowPlaying.current()
                DispatchQueue.main.async { answer(track ?? [:]) }
            }
        case "locale":
            let new=d["lang"] as? String != "en"
            if zh != new { zh=new; UserDefaults.standard.set(zh ? "zh" : "en",forKey:"interfaceLanguage");setupMenus() }
            window.title=zh ? "SYNC NINJA · 控制台" : "SYNC NINJA · Control"
            stage.title=zh ? "SYNC NINJA · 舞台" : "SYNC NINJA · Stage"
        case "regions":(window as? PresentationWindow)?.updateDragRegions(d)
        case "folder":answer(musicFolder?.path ?? "")
        case "chooseFolder":chooseFolder(answer)
        case "clearFolder":musicFolder=nil;answer(true)
        case "pickSong":chooseAudio(bind:false,key:"",answer:answer)
        case "linkFile":chooseAudio(bind:true,key:d["key"] as? String ?? "",answer:answer)
        case "unlink":
            UserDefaults.standard.removeObject(forKey:mediaKey(d["key"] as? String ?? ""));answer(true)
        case "guideFinished":
            UserDefaults.standard.set(true, forKey:"ConnectionGuideSeen")
        case "seratoSource":
            UserDefaults.standard.set(d["enabled"] as? Bool == true, forKey:"UseSeratoRemote")
            if d["enabled"] as? Bool == true {
                seratoSource.start { [weak self] name, payload in self?.send(name, payload) }
            } else { seratoSource.stop() }
        case "seratoClock":seratoSource.readClock(d["enabled"] as? Bool == true)
        case "voice":
            guard source === view, let items = d["items"] as? [[String: Any]] else { return }
            vocals.update(items)
        case "media":
            guard let token = d["token"] as? Int, d["key"] is String else { return }
            mediaSerial &+= 1
            mediaTokens[mediaSerial] = token
            var query = d
            query["token"] = mediaSerial
            localSearch(query)
        case "play":
            guard let p=player else {answer(false);return}
            if d["value"] as? Bool == true {
                if p.currentTime >= p.duration-0.01 {p.currentTime=0}
                answer(p.play())
            } else {p.pause();answer(true)}
            lastPlayerTime = -1;playerState()
        case "seek":
            if let t=d["time"] as? Double,let p=player,t.isFinite {
                p.currentTime=max(0,min(t,p.duration));playerState()
            }
        case "copy":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(d["text"] as? String ?? "",forType:.string)
        case "fonts":answer(fontMap)
        case "addFont":openFont(answer)
        case "removeFont":
            guard let key=d["key"] as? String,fontMap[key] != nil else {answer(false);return}
            try? FileManager.default.removeItem(at:fontDirectory.appendingPathComponent(key));fontMap[key]=nil
            answer(true)
        case "loadFont":
            guard let key=d["key"] as? String,fontMap[key] != nil else {answer(false);return}
            let path=fontDirectory.appendingPathComponent(key)
            DispatchQueue.global(qos:.userInitiated).async {
                let data=try? Data(contentsOf:path).base64EncodedString()
                DispatchQueue.main.async {answer(data ?? "")}
            }
        case "showStage": showStage()
        case "toggleStage": toggleStage()
        case "full": toggleFull()
        case "displays":
            answer(NSScreen.screens.enumerated().map { ["id": $0.offset, "name": $0.element.localizedName] as [String: Any] })
        case "moveStage":
            guard let index = d["screen"] as? Int, NSScreen.screens.indices.contains(index) else { reportStage(); return }
            moveStage(to: NSScreen.screens[index])
        case "background":
            let panel = NSOpenPanel()
            let still = d["standby"] as? Bool == true
            panel.title = still ? (zh ? "选择待机图片" : "Choose a standby image") : (zh ? "选择舞台图片" : "Choose a stage image")
            panel.allowedContentTypes = [.png, .jpeg, .heic, .webP]
            panel.beginSheetModal(for: window) { reply in
                guard reply == .OK, let url = panel.url else { answer(false); return }
                DispatchQueue.global(qos: .userInitiated).async {
                    let image = Self.scaledBackground(url,edge:still ? 3840:1600)
                    DispatchQueue.main.async { answer(image as Any? ?? false) }
                }
            }
        case "artwork":
            Artwork.lookup(title: d["title"] as? String ?? "", artist: d["artist"] as? String ?? "",
                           album: d["album"] as? String ?? "", duration: d["duration"] as? Double ?? 0) { result in
                DispatchQueue.main.async { answer(result as Any? ?? false) }
            }
        case "open":
            let panel = NSOpenPanel()
            panel.allowedContentTypes = ["ttml","xml","lrc","srt","vtt","txt"].compactMap{UTType(filenameExtension:$0)}
            panel.beginSheetModal(for:window) { reply in
                guard reply == .OK, let url = panel.url else {answer(false);return}
                guard (try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? Int.max) ?? Int.max <= 4_000_000,
                      let data = try? Data(contentsOf:url),
                      let text = String(data:data,encoding:.utf8) ?? String(data:data,encoding:.utf16) else {answer(["error":true]);return}
                answer(["text":text,"name":url.lastPathComponent])
            }
        case "fetch":
            guard let raw = d["url"] as? String,raw.utf8.count < 4096,let url = URL(string:raw),
                  url.scheme == "https",url.port == nil,url.user == nil,let host = url.host,
                  ["api.amll.dev","lrclib.net","lrc.red"].contains(host),
                  (cooldown[host] ?? Date.distantPast) <= Date() else {answer(false);return}
            var request = URLRequest(url:url)
            request.setValue("SyncNinjaStage v\(releaseVersion) (file:///SYNC%20NINJA.app/Contents/Resources/about.html)",forHTTPHeaderField:"User-Agent")
            session.dataTask(with:request) { data,resp,err in
                DispatchQueue.main.async {
                    guard let http = resp as? HTTPURLResponse else {answer(false);return}
                    if http.statusCode==429 {
                        let delay = Double(http.value(forHTTPHeaderField:"Retry-After") ?? "") ?? 60
                        self.cooldown[host] = Date().addingTimeInterval(max(1,delay)*1.15)
                    }
                    guard (200..<300).contains(http.statusCode),err == nil,let data=data,data.count<12_000_000,
                          let s=String(data:data,encoding:.utf8) else {answer(false);return}
                    answer(s)
                }
            }.resume()
        case "cache","store":
            guard let key = d["key"] as? String, !key.isEmpty else {answer(false);return}
            let name = SHA256.hash(data:Data(key.utf8)).map{String(format:"%02x",$0)}.joined()
            let url = cache.appendingPathComponent(name+".json")
            if cmd=="cache" {let old=legacyCache.appendingPathComponent(name+".json")
                answer(((try? String(contentsOf:url,encoding:.utf8)) ?? (try? String(contentsOf:old,encoding:.utf8))) as Any? ?? false)}
            else if let s = d["value"] as? String,s.utf8.count<8_000_000 {
                do {try FileManager.default.createDirectory(at:cache,withIntermediateDirectories:true)
                    try s.write(to:url,atomically:true,encoding:.utf8);answer(true)
                } catch {answer(false)}
            } else {answer(false)}
        case "pref":
            let k = "StudioAppearanceV1"
            if let v = d["value"] as? String, v.utf8.count < 16384 {UserDefaults.standard.set(v,forKey:k)}
            if let studioPrefs=UserDefaults.standard.string(forKey:k) {answer(studioPrefs)}
            else if let data=UserDefaults.standard.string(forKey:"SyncNinjaPrefs")?.data(using:.utf8),
                    let old=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                    let kept=try? JSONSerialization.data(withJSONObject:old.filter { ["online","artwork"].contains($0.key) }) {
                answer(String(data:kept,encoding:.utf8) ?? "{}")
            } else {answer("{}")}
        default: break
        }
    }
}
let app = NSApplication.shared
let delegate = App()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
