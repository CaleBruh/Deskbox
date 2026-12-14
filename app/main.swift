// Deskbox: a small Mac app that draws text widgets and games on the desktop.
//
// It opens one see-through window that covers the desktop, just below every
// ordinary window, and shows a web page in it (the files in the "web"
// folder). The page cannot touch the Mac by itself, so the app gives it one
// thing it may ask for: to run a shell command and be told what it printed.
//
// Clicks only reach the page where it has drawn something. Everywhere else
// they go straight through to the desktop underneath.
//
// Build it with build.sh. Run it with --selftest to try it without showing
// anything: it loads the page unseen, writes a report, and quits.
import AppKit
import WebKit

let appName = "Deskbox"
let scheme = "deskbox"

// A window with no title bar cannot normally take key presses. This one can.
final class DeskWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

// The first click on the page should count, not just wake the window up.
final class DeskWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

// Hands the page its own files, from the app's "web" folder and nowhere else.
final class FileHandler: NSObject, WKURLSchemeHandler {
    let root: URL
    var served = 0, missing: [String] = []
    init(root: URL) { self.root = root.standardizedFileURL }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { task.didFailWithError(URLError(.badURL)); return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
                     "json": "application/json", "png": "image/png", "svg": "image/svg+xml", "txt": "text/plain; charset=utf-8"]
        // (A path that climbs out of the folder is refused.)
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            missing.append(path)
            let answer = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
            task.didReceive(answer); task.didReceive(Data("not found".utf8)); task.didFinish()
            return
        }
        served += 1
        let type = types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let answer = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                     headerFields: ["Content-Type": type, "Content-Length": String(data.count), "Cache-Control": "no-store"])!
        task.didReceive(answer); task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var window: DeskWindow!
    var web: DeskWebView!
    var files: FileHandler!
    var statusItem: NSStatusItem?
    var pointerTimer: Timer?
    var lastPointer = NSPoint(x: -1, y: -1)
    var pageLoaded = false
    var loadError = ""
    var logLines: [String] = []
    var commandsRun = 0, pointerNotes = 0, letThrough = 0, kept = 0
    var takesClicks = false        // does the window take clicks right now, or let them through
    var layouts = LayoutNews()                 // what the page last said about where the widgets go (see layout.js)
    var settings: SettingsWindow?
    var doneItem: NSMenuItem?
    var settingsBackAfterRearranging = false
    var blockedLoads: [String] = [], refusedMessages = 0

    let selfTest = CommandLine.arguments.contains("--selftest")
    var webRoot: URL = Bundle.main.resourceURL!.appendingPathComponent("web")
    var scriptsDir: URL = Bundle.main.resourceURL!.appendingPathComponent("scripts")     // the info scripts
    var dataDir: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(appName)

    func argument(_ name: String) -> String? {
        let args = CommandLine.arguments
        guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
        return args[i + 1]
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        if let dir = argument("--web") { webRoot = URL(fileURLWithPath: dir) }
        if let dir = argument("--scripts") { scriptsDir = URL(fileURLWithPath: dir) }
        if let dir = argument("--data") { dataDir = URL(fileURLWithPath: dir) }
        try? FileManager.default.createDirectory(at: dataDir.appendingPathComponent("saves"), withIntermediateDirectories: true)

        // The page: its files, what it is told about the app, and the one
        // door it has to the Mac.
        let config = WKWebViewConfiguration()
        files = FileHandler(root: webRoot)
        config.setURLSchemeHandler(files, forURLScheme: scheme)
        if selfTest { config.websiteDataStore = .nonPersistent() }     // a trial leaves nothing behind
        // (Built before the window is, so the gap under the menu bar is worked out here too.)
        let screen = NSScreen.main!
        let frame = NSRect(x: screen.frame.minX, y: screen.frame.minY, width: screen.frame.width, height: screen.visibleFrame.maxY - screen.frame.minY)
        var told: [String: Any] = ["name": appName, "data": dataDir.path, "scripts": scriptsDir.path, "top": screen.frame.maxY - frame.maxY, "selfTest": selfTest]
        if let text = savesToImport() { told["importSaves"] = text }
        let toldText = String(data: try! JSONSerialization.data(withJSONObject: told), encoding: .utf8)!
        let first = """
        window.__HOST = \(toldText);
        window.__deskErrors = [];
        window.addEventListener("error", function (e) { window.__deskErrors.push(String(e.message) + " @ " + String(e.filename || "").split("/").pop() + ":" + e.lineno); });
        window.addEventListener("unhandledrejection", function (e) { window.__deskErrors.push("promise: " + String(e.reason && e.reason.message || e.reason)); });
        document.addEventListener("securitypolicyviolation", function (e) { window.__deskErrors.push("blocked by the page's rules: " + e.violatedDirective + " " + e.blockedURI); });
        """
        config.userContentController.addUserScript(WKUserScript(source: first, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(self, name: "host")

        // The window: all of the screen under the menu bar, see-through,
        // just below ordinary windows, on every desktop space.
        window = DeskWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.normalWindow)) - 1)
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        window.isReleasedWhenClosed = false
        window.ignoresMouseEvents = true           // until the pointer is over something the page has drawn
        if selfTest { window.alphaValue = 0 }      // a trial shows nothing

        web = DeskWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: config)
        web.setValue(false, forKey: "drawsBackground")       // so the desktop shows through
        web.navigationDelegate = self
        web.autoresizingMask = [.width, .height]
        web.unregisterDraggedTypes()        // a file or link dropped on a widget is not opened in it
        window.contentView = web
        window.makeFirstResponder(web)
        window.orderFront(nil)
        web.load(URLRequest(url: URL(string: scheme + "://app/index.html")!))

        if !selfTest {
            let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
            item.button?.image = NSImage(systemSymbolName: "square.grid.2x2", accessibilityDescription: appName)
            let menu = NSMenu()
            menu.addItem(withTitle: "Settings...", action: #selector(openSettings), keyEquivalent: ",").target = self
            let done = menu.addItem(withTitle: "Done Rearranging", action: #selector(doneRearranging), keyEquivalent: "")
            done.target = self
            done.isHidden = true
            doneItem = done
            menu.addItem(.separator())
            menu.addItem(withTitle: "Reload", action: #selector(reload), keyEquivalent: "r").target = self
            menu.addItem(.separator())
            menu.addItem(withTitle: "Quit " + appName, action: #selector(quit), keyEquivalent: "q").target = self
            item.menu = menu
            statusItem = item
        }
        // (A trial never watches the real pointer and never takes a real click.)
        if !selfTest { pointerTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in self?.pointerTick() } }
        if selfTest { DispatchQueue.main.asyncAfter(deadline: .now() + 7) { self.finishSelfTest() } }
    }

    // --import-saves <file>: take over the scores saved somewhere else (by
    // the Übersicht widget this app grew out of). The file is only read,
    // never changed. Its text is handed to the page, which puts the saves
    // in place before anything starts (see main.js). Use it once.
    func savesToImport() -> String? {
        guard !selfTest, let from = argument("--import-saves") else { return nil }
        return try? String(contentsOfFile: from, encoding: .utf8)
    }

    @objc func reload() { pageLoaded = false; web.reload() }

    @objc func quit() { NSApp.terminate(nil) }

    // ---- where the widgets go (the page does the work: web/layout.js)
    func tellPage(_ ask: String) { web.evaluateJavaScript("window.__deskLayout && window.__deskLayout(\(ask))", completionHandler: nil) }

    func makeSettings() -> SettingsWindow {
        if let s = settings { return s }
        let s = SettingsWindow()
        s.onPick = { [weak self] n in self?.tellPage("{use: \(n)}") }
        s.onRearrange = { [weak self] in self?.startRearranging() }
        s.show(layouts)
        settings = s
        return s
    }

    @objc func openSettings() { makeSettings().open() }

    // Rearranging changes My own. Starting it from a ready-made setup makes
    // My own a copy of that setup, so ask first if that would undo work.
    func startRearranging() {
        let own = layouts.choices.count - 1
        if layouts.current != own && layouts.ownMade {
            let alert = NSAlert()
            alert.messageText = "Start My own again from \"\(layouts.choices[layouts.current].name)\"?"
            alert.informativeText = "This replaces the arrangement you made before. To change that one instead, pick My own first."
            alert.addButton(withTitle: "Replace")
            alert.addButton(withTitle: "Cancel")
            if alert.runModal() != .alertFirstButtonReturn { return }
        }
        settingsBackAfterRearranging = settings?.window.isVisible ?? false
        settings?.window.orderOut(nil)
        // Keys (Esc, the arrows) should come to the widgets while rearranging.
        NSApp.activate(ignoringOtherApps: true)
        window.makeKey()
        tellPage("{rearrange: true}")
    }

    @objc func doneRearranging() { tellPage("{move: false}") }

    func heardAboutLayouts(_ body: [String: Any]) {
        let wasMoving = layouts.moving
        layouts = LayoutNews(body)
        settings?.show(layouts)
        doneItem?.isHidden = !layouts.moving
        if wasMoving && !layouts.moving && settingsBackAfterRearranging {
            settingsBackAfterRearranging = false
            settings?.open()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { pageLoaded = true }

    // The window only ever shows the app's own page. Anything else (a link,
    // a dropped file, a page that tries to go elsewhere) is refused, because
    // whatever is shown here could ask to run commands.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, url.scheme == scheme, url.host == "app" { decisionHandler(.allow); return }
        blockedLoads.append(String((action.request.url?.absoluteString ?? "?").prefix(80)))
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loadError = error.localizedDescription }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loadError = error.localizedDescription }

    // ---- what the page may ask for
    // Only the app's own page, in the window itself (not a frame inside it),
    // may ask.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == scheme, origin.host == "app" else { refusedMessages += 1; return }
        guard let body = message.body as? [String: Any], let kind = body["kind"] as? String else { return }
        if kind == "layout" { heardAboutLayouts(body); return }
        if kind == "run", let id = body["id"] as? Int, let command = body["command"] as? String { run(id: id, command: command) }
        else if kind == "log", let text = body["text"] as? String { logLines.append(text); if logLines.count > 200 { logLines.removeFirst() } }
    }

    // Run a shell command and tell the page what it printed.
    func run(id: Int, command: String) {
        commandsRun += 1
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/bash")
        process.arguments = ["-c", command]
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin"
        env["DESKBOX_SAVES"] = dataDir.appendingPathComponent("saves").path
        process.environment = env
        let out = Pipe()
        process.standardOutput = out
        process.standardError = FileHandle.nullDevice
        process.standardInput = FileHandle.nullDevice
        DispatchQueue.global(qos: .userInitiated).async {
            var ok = false, text = ""
            do {
                try process.run()
                // Nothing the page asks for should take long: stop it after a
                // minute, and whatever it started too.
                let pid = process.processIdentifier
                DispatchQueue.global().asyncAfter(deadline: .now() + 60) {
                    guard process.isRunning else { return }
                    let children = Process()
                    children.executableURL = URL(fileURLWithPath: "/usr/bin/pkill")
                    children.arguments = ["-TERM", "-P", String(pid)]
                    try? children.run()
                    children.waitUntilExit()
                    process.terminate()
                }
                var data = out.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()
                ok = process.terminationStatus == 0
                // No widget needs more than this; a runaway command cannot fill the memory.
                if data.count > 1_000_000 { data = data.prefix(1_000_000) }
                text = String(decoding: data, as: UTF8.self)
            } catch { text = "" }
            let reply = String(data: try! JSONSerialization.data(withJSONObject: [id, ok, text]), encoding: .utf8)!
            DispatchQueue.main.async { self.web.evaluateJavaScript("window.__hostReply && window.__hostReply.apply(null, \(reply))", completionHandler: nil) }
        }
    }

    // ---- the pointer
    // Is another app's window over this place on the screen?
    func covered(_ p: NSPoint) -> Bool {
        let id = CGWindowID(window.windowNumber)
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenAboveWindow, .excludeDesktopElements], id) as? [[String: Any]] else { return false }
        let top = NSScreen.screens[0].frame.maxY                  // these lists measure from the top of the screen
        let point = CGPoint(x: p.x, y: top - p.y)
        for w in list {
            let layer = w[kCGWindowLayer as String] as? Int ?? 0
            if layer < 0 || layer >= 20 { continue }              // ordinary windows and panels only
            if (w[kCGWindowAlpha as String] as? Double ?? 1) <= 0 { continue }
            guard let b = w[kCGWindowBounds as String] as? [String: Any], let rect = CGRect(dictionaryRepresentation: b as CFDictionary) else { continue }
            if rect.contains(point) { return true }
        }
        return false
    }

    // Thirty times a second: where is the pointer? Over something the page
    // has drawn, the window takes clicks. Over bare desktop it lets them
    // through, and only tells the page where the pointer is.
    func pointerTick() {
        let p = NSEvent.mouseLocation
        if p == lastPointer || !pageLoaded { return }
        lastPointer = p
        let f = window.frame
        let x = p.x - f.minX, y = f.maxY - p.y
        let buttons = NSEvent.pressedMouseButtons
        if x < 0 || y < 0 || x > f.width || y > f.height || covered(p) {
            if buttons == 0 { setTakesClicks(false) }
            return
        }
        pointerAt(x: x, y: y, buttons: buttons)
    }

    // The pointer is at this place in the window (measured from its top
    // left). Ask the page whether it has drawn something there, and take
    // clicks or let them through to match.
    func pointerAt(x: CGFloat, y: CGFloat, buttons: Int, done: (() -> Void)? = nil) {
        pointerNotes += 1
        web.evaluateJavaScript("window.__hostPointer ? window.__hostPointer(\(x), \(y), \(buttons)) : false") { result, _ in
            defer { done?() }
            if !self.selfTest && NSEvent.pressedMouseButtons != 0 { return }        // never change over in the middle of a drag
            let drawn = (result as? Bool) ?? false
            if drawn { self.kept += 1 } else { self.letThrough += 1 }
            self.setTakesClicks(drawn)
        }
    }

    func setTakesClicks(_ want: Bool) {
        takesClicks = want
        if !selfTest { window.ignoresMouseEvents = !want }
    }

    // ---- trying it without showing anything
    func finishSelfTest() {
        let ask = "window.__deskSelfTest ? window.__deskSelfTest() : JSON.stringify({ page: 'no self test in the page', errors: window.__deskErrors })"
        web.callAsyncJavaScript("return await (async () => { return \(ask); })()", arguments: [:], in: nil, in: .page) { result in
            var page: Any = "no answer"
            if case .success(let value) = result, let text = value as? String, let data = text.data(using: .utf8), let parsed = try? JSONSerialization.jsonObject(with: data) { page = parsed }
            else if case .failure(let error) = result { page = "failed: " + error.localizedDescription }
            // The pointer, pretended: once over the column, once over bare desktop.
            self.pointerAt(x: 1216, y: 56, buttons: 0) {
                let takesClicksOverColumn = self.takesClicks
                self.pointerAt(x: 60, y: 600, buttons: 0) {
                    let letsClicksThroughOverDesktop = !self.takesClicks
                    self.writeSelfTest(page: page, clicks: ["takesClicksOverColumn": takesClicksOverColumn, "letsClicksThroughOverDesktop": letsClicksThroughOverDesktop,
                                                            "anotherWindowOverThePointerNow": self.covered(NSEvent.mouseLocation)])
                }
            }
        }
    }

    func writeSelfTest(page: Any, clicks: [String: Any]) {
        // A picture of the Settings window as it would look, drawn by the app
        // itself (nothing is shown on the screen), to check how it looks.
        if let view = makeSettings().window.contentView {
            view.appearance = NSAppearance(named: .aqua)
            if let picture = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
                NSColor.windowBackgroundColor.setFill()
                view.cacheDisplay(in: view.bounds, to: picture)
                try? picture.representation(using: .png, properties: [:])?.write(to: dataDir.appendingPathComponent("settings-preview.png"))
            }
        }
        do {
            let f = self.window.frame
            let report: [String: Any] = [
                "app": appName, "pageLoaded": self.pageLoaded, "loadError": self.loadError,
                "window": ["x": f.minX, "y": f.minY, "width": f.width, "height": f.height, "level": self.window.level.rawValue, "seeThrough": !self.window.isOpaque],
                "filesServed": self.files.served, "filesMissing": self.files.missing, "commandsRun": self.commandsRun,
                "blockedLoads": self.blockedLoads, "refusedMessages": self.refusedMessages, "layoutAsToldByPage": ["current": self.layouts.current, "moving": self.layouts.moving, "choices": self.layouts.choices.map { $0.name },
                                       "widgets": self.layouts.widgets.count, "placesInEach": self.layouts.choices.map { $0.spots.count }],
                "settingsWindow": ["tiles": self.makeSettings().tiles.filter { !$0.isHidden }.count, "shownOnScreen": self.settings?.window.isVisible ?? false],
                "pointer": ["notes": self.pointerNotes, "keptClicks": self.kept, "letClicksThrough": self.letThrough], "clicks": clicks,
                "log": self.logLines, "page": page,
            ]
            let data = try! JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys])
            try? data.write(to: self.dataDir.appendingPathComponent("selftest-report.json"))
            NSApp.terminate(nil)
        }
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)        // no Dock icon
app.run()
