// The Settings window: pick where the widgets go.
//
// Six choices, each shown as a small picture of the screen: the five
// ready-made setups and "My own". Clicking one puts the widgets there at
// once. "Rearrange Widgets..." hides this window and lets the widgets be
// dragged about on the desktop (the page does that: web/layout.js); when
// that is done (Esc), this window comes back.
//
// Everything it shows comes from the page, which says what the choices are
// and where each widget goes in each (see tellApp in layout.js).
import AppKit

// What the page last said about the layouts.
struct LayoutNews {
    var current = 0
    var moving = false
    var ownMade = false
    var screen = NSSize(width: 1710, height: 1112)
    var widgets: [String: NSSize] = [:]
    var choices: [(name: String, spots: [String: NSPoint])] = []

    // Read the page's message. Anything odd in it is left out.
    init() {}
    init(_ body: [String: Any]) {
        current = body["current"] as? Int ?? 0
        moving = body["moving"] as? Bool ?? false
        ownMade = body["ownMade"] as? Bool ?? false
        if let s = body["screen"] as? [String: Any], let w = s["width"] as? Double, let h = s["height"] as? Double, w > 0, h > 0 {
            screen = NSSize(width: w, height: h)
        }
        for w in body["widgets"] as? [[String: Any]] ?? [] {
            if let id = w["id"] as? String, let width = w["w"] as? Double, let height = w["h"] as? Double { widgets[id] = NSSize(width: width, height: height) }
        }
        for c in body["layouts"] as? [[String: Any]] ?? [] {
            guard let name = c["name"] as? String, let spots = c["spots"] as? [String: Any] else { continue }
            var places: [String: NSPoint] = [:]
            for (id, p) in spots {
                if let p = p as? [String: Any], let x = p["x"] as? Double, let y = p["y"] as? Double { places[id] = NSPoint(x: x, y: y) }
            }
            choices.append((name: name, spots: places))
        }
    }
}

// One choice: a small picture of the screen with the widgets drawn as boxes,
// and its name under it. The one in use has a blue frame.
final class LayoutTile: NSView {
    var news = LayoutNews()
    var index = 0
    var onPick: ((Int) -> Void)?
    var hovering = false { didSet { needsDisplay = true } }

    override init(frame: NSRect) {
        super.init(frame: frame)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
        setAccessibilityRole(.button)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override var isFlipped: Bool { true }       // measure from the top, as the screen places are
    override func mouseEntered(with event: NSEvent) { hovering = true }
    override func mouseExited(with event: NSEvent) { hovering = false }
    override func mouseUp(with event: NSEvent) {
        if bounds.contains(convert(event.locationInWindow, from: nil)) { onPick?(index) }
    }
    override func accessibilityPerformPress() -> Bool { onPick?(index); return true }

    override func draw(_ dirty: NSRect) {
        guard index < news.choices.count else { return }
        let choice = news.choices[index]
        let chosen = index == news.current
        setAccessibilityLabel(choice.name + (chosen ? ", in use" : ""))
        // The screen, scaled to fit above the name.
        let nameHeight: CGFloat = 22
        let room = NSRect(x: 4, y: 4, width: bounds.width - 8, height: bounds.height - nameHeight - 8)
        let scale = min(room.width / news.screen.width, room.height / news.screen.height)
        let screen = NSRect(x: room.midX - news.screen.width * scale / 2, y: room.minY, width: news.screen.width * scale, height: news.screen.height * scale)
        NSColor(calibratedRed: 0.13, green: 0.15, blue: 0.2, alpha: 1).setFill()
        NSBezierPath(roundedRect: screen, xRadius: 4, yRadius: 4).fill()
        // The widgets. The column is taller than its box says when a game is
        // open; it is drawn at a middling height.
        for (id, p) in choice.spots {
            guard var size = news.widgets[id] else { continue }
            if id == "column" { size.height = 600 }
            let r = NSRect(x: screen.minX + p.x * scale, y: screen.minY + p.y * scale, width: size.width * scale, height: size.height * scale)
            (id == "column" ? NSColor(calibratedWhite: 1, alpha: 0.75) : NSColor(calibratedWhite: 1, alpha: 0.38)).setFill()
            NSBezierPath(roundedRect: r.insetBy(dx: 0.5, dy: 0.5), xRadius: 1, yRadius: 1).fill()
        }
        // The frame: blue for the one in use, grey when the pointer is over it.
        if chosen || hovering {
            (chosen ? NSColor.controlAccentColor : NSColor.secondaryLabelColor).setStroke()
            let frame = NSBezierPath(roundedRect: screen.insetBy(dx: -2, dy: -2), xRadius: 5, yRadius: 5)
            frame.lineWidth = chosen ? 3 : 1.5
            frame.stroke()
        }
        // The name, and a note on My own if it was never arranged.
        var name = choice.name
        if index == news.choices.count - 1 && !news.ownMade { name += " (not arranged yet)" }
        let style = NSMutableParagraphStyle()
        style.alignment = .center
        let font = chosen ? NSFont.boldSystemFont(ofSize: 12) : NSFont.systemFont(ofSize: 12)
        (name as NSString).draw(in: NSRect(x: 0, y: bounds.height - nameHeight + 3, width: bounds.width, height: nameHeight),
                                withAttributes: [.font: font, .foregroundColor: NSColor.labelColor, .paragraphStyle: style])
    }
}

final class SettingsWindow: NSObject, NSWindowDelegate {
    let window: NSWindow
    var tiles: [LayoutTile] = []
    let note = NSTextField(wrappingLabelWithString: "")
    let rearrange = NSButton(title: "Rearrange Widgets...", target: nil, action: nil)
    var onPick: ((Int) -> Void)?
    var onRearrange: (() -> Void)?

    override init() {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 760, height: 494), styleMask: [.titled, .closable], backing: .buffered, defer: true)
        super.init()
        window.title = "Deskbox Settings"
        window.isReleasedWhenClosed = false
        window.delegate = self
        let view = NSView(frame: window.contentRect(forFrameRect: window.frame))
        window.contentView = view

        let title = NSTextField(labelWithString: "Where the widgets go")
        title.font = NSFont.boldSystemFont(ofSize: 15)
        title.frame = NSRect(x: 24, y: 452, width: 500, height: 22)
        view.addSubview(title)
        let help = NSTextField(labelWithString: "Pick a ready-made setup, or arrange the widgets your own way.")
        help.textColor = .secondaryLabelColor
        help.frame = NSRect(x: 24, y: 430, width: 700, height: 18)
        view.addSubview(help)

        // Six tiles, three to a row.
        let tileSize = NSSize(width: 228, height: 160)
        for i in 0..<6 {
            let col = CGFloat(i % 3), row = CGFloat(i / 3)
            let tile = LayoutTile(frame: NSRect(x: 24 + col * (tileSize.width + 8), y: 250 - row * (tileSize.height + 12), width: tileSize.width, height: tileSize.height))
            tile.index = i
            tile.onPick = { [weak self] n in self?.onPick?(n) }
            tiles.append(tile)
            view.addSubview(tile)
        }

        rearrange.target = self
        rearrange.action = #selector(rearrangeClicked)
        rearrange.bezelStyle = .rounded
        rearrange.frame = NSRect(x: 20, y: 18, width: 190, height: 32)
        view.addSubview(rearrange)
        note.frame = NSRect(x: 220, y: 14, width: 516, height: 40)
        note.textColor = .secondaryLabelColor
        note.font = NSFont.systemFont(ofSize: 11)
        view.addSubview(note)
    }

    @objc func rearrangeClicked() { onRearrange?() }

    // Show what the page last said.
    func show(_ news: LayoutNews) {
        for tile in tiles { tile.news = news; tile.isHidden = tile.index >= news.choices.count; tile.needsDisplay = true }
        let inUse = news.current < news.choices.count ? news.choices[news.current].name : "?"
        if news.current == news.choices.count - 1 {
            note.stringValue = "In use: My own. Rearrange to move the widgets on the desktop by dragging them; press Esc when you are done."
        } else {
            note.stringValue = "In use: \(inUse). Rearranging starts My own from this setup; the ready-made setups never change."
        }
    }

    func open() {
        if !window.isVisible { window.center() }
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }
}
