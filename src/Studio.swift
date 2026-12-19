import AppKit
@preconcurrency import AVFoundation
import UniformTypeIdentifiers
import CryptoKit


struct MediaTags {
    let title, artist, album, genre: String
    let bpm: Double
    static func read(_ url: URL) async -> MediaTags {
        let asset = AVURLAsset(url: url)
        let items = (try? await asset.load(.metadata)) ?? []
        func value(_ names: [String]) async -> String {
            for item in items {
                let last = item.identifier?.rawValue.components(separatedBy: "/").last ?? ""
                if names.contains(item.commonKey?.rawValue ?? "") || names.contains(last),
                   let str = (try? await item.load(.stringValue))?.trimmingCharacters(in: .whitespacesAndNewlines), !str.isEmpty {
                    return String(str.prefix(512))
                }
            }
            return ""
        }
        let title = await value(["title","TIT2","©nam"])
        return MediaTags(title: title.isEmpty ? url.deletingPathExtension().lastPathComponent : title,
                         artist: await value(["artist","TPE1","©ART"]), album: await value(["albumName","TALB","©alb"]),
                         genre: await value(["genre","TCON","©gen"]), bpm: Double(await value(["tmpo","TBPM","tempo"])) ?? 0)
    }
}

extension App {
    var musicFolder: URL? {
        get { UserDefaults.standard.url(forKey: "musicFolder") }
        set { UserDefaults.standard.set(newValue,forKey:"musicFolder") }
    }
    var support: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(Bundle.main.bundleIdentifier ?? "local.syncninja.stage")
    }
    var fontDirectory: URL { support.appendingPathComponent("Fonts") }
    var fontMap: [String:String] {
        get { UserDefaults.standard.dictionary(forKey:"UserFontNames") as? [String:String] ?? [:] }
        set { UserDefaults.standard.set(newValue,forKey:"UserFontNames") }
    }
    func openFont(_ answer: @escaping (Any)->Void) {
        let panel=NSOpenPanel()
        panel.title=zh ? "添加歌词字体" : "Add lyric font"
        panel.allowedContentTypes=["ttf","otf","woff","woff2"].compactMap { UTType(filenameExtension:$0) }
        panel.beginSheetModal(for:window) { reply in
            guard reply == .OK, let url=panel.url else {answer(false);return}
            guard let size = try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize,
                  size <= 36_000_000, let data=try? Data(contentsOf:url), data.count>16,
                  let head=String(bytes:data.prefix(4),encoding:.isoLatin1),
                  ["\u{0}\u{1}\u{0}\u{0}","OTTO","true","wOFF","wOF2"].contains(head) else {answer(["error":true]);return}
            let name=String(url.deletingPathExtension().lastPathComponent.prefix(90))
            let key="SN"+SHA256.hash(data:data).prefix(10).map{String(format:"%02x",$0)}.joined()
            do {
                try FileManager.default.createDirectory(at:self.fontDirectory,withIntermediateDirectories:true)
                try data.write(to:self.fontDirectory.appendingPathComponent(key),options:.atomic)
                self.fontMap[key]=name
                answer(["key":key,"label":name])
            } catch { answer(["error":true]) }
        }
    }
    func chooseFolder(_ answer: @escaping (Any)->Void) {
        let panel=NSOpenPanel()
        panel.title=zh ? "选择本地曲库" : "Choose a music folder"
        panel.canChooseDirectories=true; panel.canChooseFiles=false; panel.directoryURL=musicFolder
        panel.beginSheetModal(for:window) { reply in
            guard reply == .OK,let url=panel.url else {answer(false);return}
            self.musicFolder=url
            answer(url.path)
        }
    }
    func chooseAudio(bind: Bool, key: String, answer:@escaping (Any)->Void) {
        let panel=NSOpenPanel()
        panel.title=bind ? (zh ? "关联当前曲目的原文件" : "Link original audio file") : (zh ? "打开歌曲" : "Open song")
        panel.allowedContentTypes=[.audio]
        panel.directoryURL=musicFolder
        panel.beginSheetModal(for:window) { reply in
            guard reply == .OK,let url=panel.url else {answer(false);return}
            if bind {
                if !key.isEmpty { UserDefaults.standard.set(url,forKey:self.mediaKey(key)) }
                answer(true)
            } else { self.prepareSong(url,answer:answer) }
        }
    }
    func mediaKey(_ key:String) -> String {
        "Linked-"+SHA256.hash(data:Data(key.utf8)).map{String(format:"%02x",$0)}.joined()
    }
    func prepareSong(_ file: URL, answer:@escaping (Any)->Void) {
        Task.detached(priority: .userInitiated) {
            guard let audio=try? AVAudioPlayer(contentsOf:file), audio.duration.isFinite, audio.duration>0, audio.prepareToPlay() else {
                DispatchQueue.main.async { answer(["error":true]) }; return
            }
            let t=await MediaTags.read(file)
            DispatchQueue.main.async {
                self.player?.stop()
                self.player=audio; self.localURL=file;self.lastPlayerTime=0;self.lastPlayerRunning=false
                answer(["title":t.title,"artist":t.artist,"album":t.album,"genre":t.genre,"duration":audio.duration,"bpm":t.bpm,"name":file.lastPathComponent] as [String:Any])
            }
        }
    }
    func playerState() {
        guard let p=player else {return}
        if p.isPlaying || lastPlayerTime != p.currentTime || lastPlayerRunning != p.isPlaying {
            lastPlayerTime=p.currentTime;lastPlayerRunning=p.isPlaying
            send("player",["time":lastPlayerTime,"playing":lastPlayerRunning] as [String:Any])
        }
    }
    func localSearch(_ d:[String:Any]) {
        guard let token=d["token"] as? Int, let key=d["key"] as? String else {return}
        let direct=d["local"] as? Bool == true
        let linked=UserDefaults.standard.url(forKey:mediaKey(key))
        let manual=linked.flatMap{FileManager.default.isReadableFile(atPath:$0.path) ? $0 : nil}
        let file=direct ? localURL : (manual ?? seratoSource.original(d))
        let valid=file.flatMap{FileManager.default.isReadableFile(atPath:$0.path) ? $0 : nil}
        media.lookup(title:d["title"] as? String ?? "",artist:d["artist"] as? String ?? "",
                     album:d["album"] as? String ?? "",duration:d["duration"] as? Double ?? 0,
                     folder:musicFolder,file:valid, resolved: { [weak self] url, stamp in
            self?.resolveVoiceSource(token, url: url, fingerprint: stamp)
        }) { [weak self] value in
            var result=value;result["token"]=token;result["linked"]=manual != nil && !direct
            // Send a single low-band array across the WebKit bridge. Serato
            // uses absolute RMS. djay scales the fraction by its channel meter.
            result.removeValue(forKey:d["seratoDeck"] == nil ? "lowRMS" : "lowShare")
            self?.send("media",result)
        }
    }
}
