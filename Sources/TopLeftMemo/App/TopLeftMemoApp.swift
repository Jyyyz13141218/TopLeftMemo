import AppKit
import SwiftUI

@main
struct TopLeftMemoApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        Settings {
            EmptyView()
        }
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var statusItem: NSStatusItem?
    private let store = MemoStore()
    private lazy var reminderEngine = ReminderEngine(store: store)
    private let aiService = AIService()
    private let syncService = SyncService()
    private let panelController = FloatingPanelController()

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        syncService.bind(store: store)

        let uiState = WidgetUIState()
        let settingsState = AISettingsState(
            aiConfig: aiService.config,
            syncConfig: syncService.config
        )

        let rootView = WidgetRootView(
            store: store,
            reminderEngine: reminderEngine,
            aiService: aiService,
            syncService: syncService,
            panelController: panelController,
            uiState: uiState,
            settingsState: settingsState
        )
        panelController.attach(rootView: rootView)

        reminderEngine.onReminderTriggered = { [weak self] _ in
            self?.panelController.setHasActiveReminder(true)
        }

        setupStatusItem()
    }

    private func setupStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.image = NSImage(systemSymbolName: "checklist", accessibilityDescription: "TopLeftMemo")

        let menu = NSMenu()
        menu.addItem(NSMenuItem(title: "展开/锁定左上角备忘录", action: #selector(togglePin), keyEquivalent: "m"))
        menu.addItem(NSMenuItem.separator())
        menu.addItem(NSMenuItem(title: "退出 TopLeftMemo", action: #selector(quitApp), keyEquivalent: "q"))
        item.menu = menu
        self.statusItem = item
    }

    @objc private func togglePin() {
        panelController.togglePin()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }
}
