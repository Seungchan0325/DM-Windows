import AppKit
import SwiftUI
import UserNotifications

@main
struct InstagramDMApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        Window("InstagramDM", id: "inbox") {
            InboxView(model: delegate.model)
                .frame(minWidth: 700, minHeight: 470)
                .background(WindowObserver(model: delegate.model))
        }
        .defaultSize(width: 900, height: 620)
        .windowStyle(.hiddenTitleBar)
        .commands {
            CommandGroup(after: .appInfo) {
                Button("Instagram 로그인") { delegate.model.login() }
                Button("Chromium 선택…") { delegate.model.chooseBrowser() }
            }
            CommandGroup(after: .toolbar) {
                Button("새로 고침") { delegate.model.reload() }
                    .keyboardShortcut("r")
            }
        }
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    let model = InboxModel()

    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        Task {
            await model.shutDown()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }
}

struct WindowObserver: NSViewRepresentable {
    let model: InboxModel

    func makeNSView(context: Context) -> FocusView {
        let view = FocusView()
        view.model = model
        return view
    }

    func updateNSView(_ view: FocusView, context: Context) {}

    final class FocusView: NSView {
        weak var model: InboxModel?
        private var observers: [any NSObjectProtocol] = []

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            observers.forEach { NotificationCenter.default.removeObserver($0) }
            observers.removeAll()
            guard let window else { return }
            window.identifier = NSUserInterfaceItemIdentifier("InstagramDM.Inbox")
            let notifications: [(Notification.Name, Any?)] = [
                (NSWindow.didBecomeKeyNotification, window), (NSWindow.didResignKeyNotification, window),
                (NSApplication.didBecomeActiveNotification, NSApp), (NSApplication.didResignActiveNotification, NSApp)
            ]
            for (name, source) in notifications {
                observers.append(NotificationCenter.default.addObserver(forName: name, object: source, queue: .main) {
                    [weak self] _ in MainActor.assumeIsolated { self?.model?.updateFocus() }
                })
            }
            model?.updateFocus()
        }

        deinit {
            observers.forEach { NotificationCenter.default.removeObserver($0) }
        }
    }
}
