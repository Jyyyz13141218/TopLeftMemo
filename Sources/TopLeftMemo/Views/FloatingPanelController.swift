import AppKit
import SwiftUI

final class KeyablePanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

@MainActor
final class FloatingPanelController: ObservableObject {
    private var panel: KeyablePanel?
    @Published var isExpanded = false
    @Published var isPinned = false
    @Published var isEditing = false
    @Published var showSettings = false

    private var collapseWorkItem: DispatchWorkItem?
    private var hasActiveReminder = false

    static let capsuleSize = NSSize(width: 240, height: 38)
    static let expandedSize = NSSize(width: 370, height: 480)

    func attach<Content: View>(rootView: Content) {
        let hosting = NSHostingView(rootView: rootView)
        hosting.wantsLayer = true
        hosting.layer?.backgroundColor = NSColor.clear.cgColor

        let panel = KeyablePanel(
            contentRect: NSRect(origin: .zero, size: Self.capsuleSize),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isMovableByWindowBackground = false
        panel.contentView = hosting

        self.panel = panel
        updatePanelFrame(size: Self.capsuleSize, animate: false)
        panel.orderFrontRegardless()
    }

    func setHovering(_ hovering: Bool) {
        collapseWorkItem?.cancel()
        if hovering {
            expand()
        } else {
            let item = DispatchWorkItem { [weak self] in
                Task { @MainActor in
                    self?.collapseIfAllowed()
                }
            }
            collapseWorkItem = item
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.30, execute: item)
        }
    }

    func setHasActiveReminder(_ active: Bool) {
        hasActiveReminder = active
        if active {
            expand(makeKey: true)
        } else {
            collapseIfAllowed()
        }
    }

    func expand(makeKey: Bool = false) {
        guard !isExpanded else {
            if makeKey { panel?.makeKeyAndOrderFront(nil) }
            return
        }
        isExpanded = true
        updatePanelFrame(size: Self.expandedSize, animate: true)
        if makeKey {
            panel?.makeKeyAndOrderFront(nil)
        }
    }

    func activateForTyping() {
        isEditing = true
        expand(makeKey: true)
        NSApp.activate(ignoringOtherApps: false)
        panel?.makeKeyAndOrderFront(nil)
    }

    func collapseIfAllowed() {
        guard !isPinned, !isEditing, !showSettings, !hasActiveReminder else { return }
        guard isExpanded else { return }
        isExpanded = false
        updatePanelFrame(size: Self.capsuleSize, animate: true)
    }

    func togglePin() {
        isPinned.toggle()
        if isPinned {
            expand(makeKey: true)
        } else {
            collapseIfAllowed()
        }
    }

    private func updatePanelFrame(size: NSSize, animate: Bool) {
        guard let panel else { return }
        let screen = NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let origin = NSPoint(
            x: visible.minX + 12,
            y: visible.maxY - size.height - 8
        )
        let targetFrame = NSRect(origin: origin, size: size)
        panel.setFrame(targetFrame, display: true, animate: animate)
    }
}
