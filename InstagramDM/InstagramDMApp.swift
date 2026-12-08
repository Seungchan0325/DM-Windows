import AppKit
import SwiftUI
import UserNotifications

@main
struct InstagramDMApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @AppStorage(AppLanguage.preferenceKey) private var savedLanguage: String?
    @State private var showingLanguageSettings = false

    private var language: AppLanguage? { savedLanguage.flatMap(AppLanguage.init(rawValue:)) }

    var body: some Scene {
        Window("InstagramDM", id: "inbox") {
            Group {
                if let language {
                    InboxView(model: delegate.model)
                        .background(WindowObserver(model: delegate.model))
                        .environment(\.locale, language.locale)
                        .sheet(isPresented: $showingLanguageSettings) {
                            LanguagePicker(selection: language, isFirstLaunch: false, apply: saveLanguage)
                        }
                } else {
                    LanguagePicker(selection: .system, isFirstLaunch: true, apply: saveLanguage)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .frame(minWidth: 700, minHeight: 470)
        }
        .defaultSize(width: 900, height: 620)
        .windowStyle(.hiddenTitleBar)
        .commands {
            CommandGroup(after: .appInfo) {
                let selectedLanguage = language ?? .system
                Button(selectedLanguage.text("Language…")) { showingLanguageSettings = true }
                    .disabled(language == nil)
                Button(selectedLanguage.text("Log In to Instagram")) { delegate.model.login() }
                    .disabled(language == nil)
                Button(selectedLanguage.text("Choose Chromium…")) { delegate.model.chooseBrowser() }
                    .disabled(language == nil)
                if delegate.model.canUseBundledChromium {
                    Button(selectedLanguage.text("Use Built-In Chromium")) { delegate.model.useBundledChromium() }
                        .disabled(language == nil)
                }
            }
            CommandGroup(after: .toolbar) {
                Button((language ?? .system).text("Refresh")) { delegate.model.reload() }
                    .disabled(language == nil)
                    .keyboardShortcut("r")
            }
        }
    }

    private func saveLanguage(_ choice: AppLanguage) {
        savedLanguage = choice.rawValue
        showingLanguageSettings = false
    }
}

private struct LanguagePicker: View {
    @Environment(\.dismiss) private var dismiss
    @State var selection: AppLanguage
    let isFirstLaunch: Bool
    let apply: (AppLanguage) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Choose a Language")
                .font(.title2.weight(.semibold))
            Picker("App Language", selection: $selection) {
                Text("System Language").tag(AppLanguage.system)
                Text(verbatim: "한국어").tag(AppLanguage.korean)
                Text(verbatim: "English").tag(AppLanguage.english)
            }
            .pickerStyle(.radioGroup)
            .labelsHidden()

            HStack {
                Spacer()
                if isFirstLaunch {
                    Button("Continue") { apply(selection) }
                        .keyboardShortcut(.defaultAction)
                } else {
                    Button("Cancel") { dismiss() }
                        .keyboardShortcut(.cancelAction)
                    Button("Save") { apply(selection) }
                        .keyboardShortcut(.defaultAction)
                }
            }
        }
        .frame(width: 290)
        .padding(28)
        .environment(\.locale, selection.locale)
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
                (NSWindow.didBecomeKeyNotification, nil), (NSWindow.didResignKeyNotification, nil),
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
