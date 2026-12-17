import AppKit
import Sparkle

// Sparkle handles the signed feed, transport, validation, atomic installation
// and relaunch. The in-app UI never supplies a URL, executable or destination.
@MainActor final class AppUpdates: NSObject, SPUUserDriver {
    typealias Choice = (SPUUserUpdateChoice) -> Void
    private let publish: ([String: Any]) -> Void
    private let performing: () -> Bool
    private lazy var updater = SPUUpdater(hostBundle: .main, applicationBundle: .main, userDriver: self, delegate: nil)
    private var started = false
    private var status = "idle", version = "", detail = ""
    private var progress = -1
    private var expected: UInt64 = 0, received: UInt64 = 0
    private var cancel: (() -> Void)?
    private var choice: Choice?
    private var retryTermination: (() -> Void)?
    private var requested = false

    init(performing: @escaping () -> Bool, publish: @escaping ([String: Any]) -> Void) {
        self.performing = performing
        self.publish = publish
        super.init()
    }
    func refresh() {
        publish(["state": status, "version": version, "detail": detail, "progress": progress])
    }
    private func update(_ state: String, _ percent: Int = -1, detail: String = "") {
        guard status != state || progress != percent || self.detail != detail else { return }
        status = state
        progress = percent
        self.detail = detail
        refresh()
    }
    func check() {
        guard choice == nil, cancel == nil, retryTermination == nil,
              !["checking","downloading","verifying","installing"].contains(status) else {
            refresh()
            return
        }
        do {
            if !started {
                try updater.start()
                started = true
            }
            guard updater.canCheckForUpdates else { return refresh() }
            requested = false
            version = ""
            update("checking")
            updater.checkForUpdates()
        } catch { fail(error) }
    }
    // Bind each button to exactly one operation. A late double-click on
    // Check must never be reinterpreted as permission to install.
    func perform(_ action: String) {
        switch action {
        case "check" where ["idle","latest","failed","incompatible"].contains(status):
            check()
        case "cancel" where status == "checking" || status == "downloading":
            guard let stop = cancel else { return }
            cancel = nil
            requested = false
            update("idle")
            stop()
        case "install" where status == "available":
            guard let start = choice else { return }
            choice = nil
            requested = true
            update("downloading", 0)
            start(.install)
        case "restart" where status == "ready":
            if let finish = choice {
                choice = nil
                update("installing")
                finish(.install)
            } else if let retry = retryTermination {
                retryTermination = nil
                update("installing")
                retry()
            }
        default: refresh()
        }
    }
    func show(_ request: SPUUpdatePermissionRequest, reply: @escaping (SUUpdatePermissionResponse) -> Void) {
        reply(SUUpdatePermissionResponse(automaticUpdateChecks: false, sendSystemProfile: false))
    }
    func showUserInitiatedUpdateCheck(cancellation: @escaping () -> Void) {
        cancel = cancellation
        update("checking")
    }
    func showUpdateFound(with item: SUAppcastItem, state: SPUUserUpdateState, reply: @escaping Choice) {
        cancel = nil
        guard state.userInitiated, !item.isInformationOnlyUpdate, let address = item.fileURL,
              address.scheme == "https", address.host == "github.com",
              address.path.hasPrefix("/harrychen501-debug/sync-ninja/releases/download/"),
              address.pathExtension == "zip" else {
            update("incompatible")
            reply(.dismiss)
            return
        }
        version = item.displayVersionString
        expected = item.contentLength
        received = 0
        choice = reply
        update("available")
    }
    func showUpdateReleaseNotes(with downloadData: SPUDownloadData) {}
    func showUpdateReleaseNotesFailedToDownloadWithError(_ error: Error) {}
    func showUpdateNotFoundWithError(_ error: Error, acknowledgement: @escaping () -> Void) {
        cancel = nil
        let reason = (error as NSError).userInfo[SPUNoUpdateFoundReasonKey] as? NSNumber
        update((reason?.intValue ?? 0) >= 3 ? "incompatible" : "latest")
        acknowledgement()
    }
    func showUpdaterError(_ error: Error, acknowledgement: @escaping () -> Void) {
        fail(error)
        acknowledgement()
    }
    private func fail(_ error: Error) {
        cancel = nil
        choice = nil
        requested = false
        retryTermination = nil
        update("failed", detail: error.localizedDescription)
    }
    func showDownloadInitiated(cancellation: @escaping () -> Void) {
        cancel = cancellation
        received = 0
        update("downloading", 0)
    }
    func showDownloadDidReceiveExpectedContentLength(_ length: UInt64) { expected = length }
    func showDownloadDidReceiveData(ofLength length: UInt64) {
        received += length
        if expected > 0 { update("downloading", Int(min(1, Double(received) / Double(expected)) * 100)) }
    }
    func showDownloadDidStartExtractingUpdate() {
        cancel = nil
        update("verifying")
    }
    func showExtractionReceivedProgress(_ value: Double) {
        if value.isFinite { update("verifying", Int(100 * max(0, min(value, 1)))) }
    }
    func showReady(toInstallAndRelaunch reply: @escaping Choice) {
        // The DJ may have started performing during the download.
        if requested && !performing() {
            update("installing")
            reply(.install)
        } else {
            choice = reply
            update("ready")
        }
    }
    func showInstallingUpdate(withApplicationTerminated terminated: Bool, retryTerminatingApplication retry: @escaping () -> Void) {
        update("installing")
        if terminated { retryTermination = nil; return }
        // Sparkle first asks the application to quit. Only show Retry for
        // a real delay instead of briefly returning to the ready screen.
        retryTermination = retry
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
            guard let self, self.status == "installing", self.retryTermination != nil else { return }
            self.update("ready")
        }
    }
    func showUpdateInstalledAndRelaunched(_ relaunched: Bool, acknowledgement: @escaping () -> Void) {
        update("latest")
        acknowledgement()
    }
    func dismissUpdateInstallation() {
        cancel = nil
        choice = nil
        retryTermination = nil
        requested = false
        if ["checking","downloading","verifying","available","ready"].contains(status) { update("idle") }
    }
}
