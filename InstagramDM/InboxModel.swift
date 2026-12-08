import AppKit
import SwiftUI
import UserNotifications

@MainActor
final class InboxModel: ObservableObject {
    enum State: Equatable {
        case needsBrowser, connecting, loginRequired, authenticating, paused, ready, failed(String)
    }

    @Published private(set) var state: State = .needsBrowser
    @Published private(set) var conversations: [Conversation] = []
    @Published private(set) var canLoadMore = false
    @Published private(set) var loadingMore = false
    @Published private(set) var snapshot: Snapshot?
    @Published private(set) var messages: [Message] = []
    @Published private(set) var canLoadOlder = false
    @Published private(set) var loadingOlder = false
    @Published private(set) var remoteTyping = false
    @Published private(set) var historyAnchor: String?
    @Published private(set) var selected: String?
    @Published private(set) var selectedThread: String?
    @Published private(set) var network = NetworkStatus()
    @Published private(set) var sending = false
    @Published private(set) var importingSession = false
    @Published private(set) var resolvingAttachmentID: String?
    @Published var actionError: String?
    @Published private(set) var notificationStatus = "확인 중"

    private var executable: URL?
    private var browser: InstagramBrowser?
    @Published private(set) var isFocused = false
    private var work: Task<Void, Never>?
    private var pagination: Task<Void, Never>?
    private var historyPagination: Task<Void, Never>?
    private var messageThread: String?
    private var tabSwitch: Task<Void, Never>?
    private var notificationPolling: Task<Void, Never>?
    private var farthestInboxPosition = 0.0
    private let profile = URL.applicationSupportDirectory
        .appending(path: "InstagramDM/Chromium", directoryHint: .isDirectory)

    var canSend: Bool { isFocused && state == .ready && selectedThread != nil && snapshot?.thread == selectedThread && snapshot?.canSend == true && !sending }
    var hasCurrentTranscript: Bool {
        selectedThread != nil && messageThread == selectedThread && snapshot?.thread == selectedThread
    }

    var title: String {
        conversations.first { $0.id == selected }?.name ?? snapshot?.title.nonEmpty ?? "대화"
    }

    init() {
        let arguments = ProcessInfo.processInfo.arguments
        let provided = arguments.firstIndex(of: "--chromium").flatMap { index in
            arguments.indices.contains(index + 1) ? arguments[index + 1] : nil
        }
        let options = [provided, UserDefaults.standard.string(forKey: "ChromiumExecutable"),
                       "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
        executable = options.compactMap { $0 }.map { URL(fileURLWithPath: $0) }
            .first { FileManager.default.isExecutableFile(atPath: $0.path) }
        if let executable {
            UserDefaults.standard.set(executable.path, forKey: "ChromiumExecutable")
            state = .paused
        }
    }

    func chooseBrowser() {
        guard state != .authenticating else { return }
        let panel = NSOpenPanel()
        panel.title = "Chromium 또는 Chrome 앱 선택"
        panel.allowedContentTypes = [.applicationBundle]
        guard panel.runModal() == .OK, let url = panel.url,
              let binary = Bundle(url: url)?.executableURL else { return }
        Task {
            stopNotificationPolling()
            pause()
            await browser?.stop()
            browser = nil
            executable = binary
            UserDefaults.standard.set(binary.path, forKey: "ChromiumExecutable")
            reload()
        }
    }

    func updateFocus() {
        let focused = NSApp.isActive && NSApp.keyWindow?.identifier?.rawValue == "InstagramDM.Inbox"
        guard focused != isFocused else { return }
        isFocused = focused
        if !focused {
            pagination?.cancel()
            historyPagination?.cancel()
        }
        tabSwitch?.cancel()
        if state == .ready, let browser {
            tabSwitch = Task { [weak self] in
                do {
                    try Task.checkCancellation()
                    try await browser.setConversationVisible(focused)
                } catch {
                    guard let self, !Task.isCancelled else { return }
                    if focused { reload() } else { pause() }
                }
            }
        } else if focused {
            reload()
        } else {
            pause()
        }
    }

    func loadMore() {
        guard state == .ready, isFocused, canLoadMore, pagination == nil, let browser else { return }
        loadingMore = true
        pagination = Task { [weak self] in
            guard let self else { return }
            defer {
                loadingMore = false
                pagination = nil
            }
            let existing = Set(conversations.map(\.id))
            do {
                for _ in 0..<3 {
                    try Task.checkCancellation()
                    let before = farthestInboxPosition
                    _ = try await browser.scrollInbox(from: before)
                    var latest: Snapshot?
                    for _ in 0..<8 {
                        try await Task.sleep(for: .milliseconds(150))
                        let next = try await browser.snapshot()
                        try Task.checkCancellation()
                        guard next.thread == selectedThread, next.isDirect && !next.loginRequired else { return }
                        latest = next
                        mergeConversations(from: next)
                        if next.conversations.contains(where: { !existing.contains($0.id) }) { return }
                    }
                    if let latest, !latest.inboxCanAdvance && latest.inboxScrollTop <= before + 1 { return }
                }
            } catch {
                if !Task.isCancelled { actionError = error.localizedDescription }
            }
        }
    }

    func loadOlderMessages() {
        guard state == .ready, isFocused, canLoadOlder, historyPagination == nil,
              resolvingAttachmentID == nil, let thread = selectedThread, let browser else { return }
        historyAnchor = nil
        loadingOlder = true
        historyPagination = Task { [weak self] in
            guard let self else { return }
            defer {
                loadingOlder = false
                historyPagination = nil
            }
            let first = messages.first?.id
            do {
                for _ in 0..<12 {
                    try Task.checkCancellation()
                    let moved = try await browser.scrollHistory(thread: thread)
                    for _ in 0..<5 {
                        try await Task.sleep(for: .milliseconds(160))
                        let result = try await browser.snapshot()
                        try Task.checkCancellation()
                        guard result.thread == thread, selectedThread == thread else { return }
                        canLoadOlder = result.historyOffset + 1 < result.historyExtent
                        let earlier = Message.prependHistory(result.messages, to: messages)
                        if earlier.first?.id != first {
                            historyAnchor = first
                            messages = earlier
                            // Let the native scroll view restore its anchor before allowing another page.
                            try await Task.sleep(for: .milliseconds(400))
                            return
                        }
                    }
                    if !moved && !canLoadOlder { return }
                }
            } catch {
                if !Task.isCancelled { actionError = error.localizedDescription }
            }
        }
    }

    private func updateMessages(from snapshot: Snapshot, reset: Bool = false) {
        canLoadOlder = snapshot.historyOffset + 1 < snapshot.historyExtent
        if reset || messageThread != snapshot.thread {
            messageThread = snapshot.thread
            historyAnchor = nil
            messages = []
        }
        guard snapshot.thread != nil, !snapshot.messages.isEmpty else { return }
        let merged = Message.mergeWindow(snapshot.messages, into: messages, towardHistory: snapshot.historyOffset > 1)
        if messages != merged { messages = merged }
    }

    private func mergeConversations(from snapshot: Snapshot) {
        if snapshot.inboxScrollTop >= farthestInboxPosition {
            farthestInboxPosition = snapshot.inboxScrollTop
            canLoadMore = snapshot.inboxCanAdvance
        }
        guard !snapshot.conversations.isEmpty else { return }
        let incoming = Dictionary(uniqueKeysWithValues: snapshot.conversations.map { ($0.id, $0) })
        let current = Set(conversations.map(\.id))
        if snapshot.inboxScrollTop < 1 {
            conversations = snapshot.conversations + conversations.filter { incoming[$0.id] == nil }
        } else {
            conversations = conversations.map { incoming[$0.id] ?? $0 }
                + snapshot.conversations.filter { !current.contains($0.id) }
        }
    }

    func select(_ id: String?) {
        guard state == .ready, isFocused, selected != id, resolvingAttachmentID == nil else { return }
        pagination?.cancel()
        historyPagination?.cancel()
        guard let id else {
            selected = nil
            selectedThread = nil
            reload()
            return
        }
        guard let conversation = conversations.first(where: { $0.id == id }), let browser else { return }
        let previous = selected
        let previousThread = selectedThread
        state = .connecting
        remoteTyping = false
        messageThread = nil
        selected = id
        selectedThread = conversation.threadID
        actionError = nil
        if selectedThread != nil {
            reload()
            return
        }

        work?.cancel()
        work = Task { [weak self] in
            guard let self else { return }
            do {
                try await browser.activateConversation(conversation)
                try await watch(browser, waitingForThread: true)
            } catch {
                if !Task.isCancelled {
                    selected = previous
                    selectedThread = previousThread
                    state = .failed(error.localizedDescription)
                }
            }
        }
    }

    func reload() {
        guard state != .authenticating else { return }
        work?.cancel()
        pagination?.cancel()
        historyPagination?.cancel()
        tabSwitch?.cancel()
        tabSwitch = nil
        browser?.suspend()
        guard let executable else { state = .needsBrowser; return }
        guard isFocused else { state = .paused; return }
        state = .connecting
        farthestInboxPosition = 0
        canLoadMore = false
        let path = selectedThread.map { "/direct/t/\($0)/" } ?? "/direct/inbox/"
        let url = InstagramBrowser.origin.appending(path: path)
        work = Task { [weak self] in
            guard let self else { return }
            do {
                let browser = try startBrowser(executable: executable)
                try await browser.open(url)
                try await watch(browser)
            } catch {
                if !Task.isCancelled { state = .failed(error.localizedDescription) }
            }
        }
    }

    private func startNotificationPolling(_ browser: InstagramBrowser) {
        guard notificationPolling == nil else { return }
        notificationPolling = Task { [weak self, weak browser] in
            let center = UNUserNotificationCenter.current()
            var detector = InboxNotificationDetector()
            let settings = await center.notificationSettings()
            if settings.authorizationStatus == .notDetermined {
                _ = try? await center.requestAuthorization(options: [.alert, .sound])
            }
            while !Task.isCancelled {
                guard let self, let browser, self.browser === browser else { return }
                let status = await center.notificationSettings().authorizationStatus
                let allowed = status == .authorized || status == .provisional
                notificationStatus = allowed ? "켬" : "권한 필요"
                if let rows = try? await browser.notificationInbox(), !Task.isCancelled {
                    let current = isFocused && hasCurrentTranscript ? selected : nil
                    let updates = detector.update(rows, excluding: current)
                    if !updates.isEmpty {
                        let fresh = Set(rows.map(\.id))
                        conversations = rows + conversations.filter { !fresh.contains($0.id) }
                    }
                    if allowed {
                        for row in updates {
                            let content = UNMutableNotificationContent()
                            content.title = row.name
                            content.body = "새 메시지가 도착했습니다."
                            content.sound = .default
                            try? await center.add(UNNotificationRequest(
                                identifier: UUID().uuidString, content: content, trigger: nil
                            ))
                        }
                    }
                }
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    private func stopNotificationPolling() {
        notificationPolling?.cancel()
        notificationPolling = nil
        browser?.closeNotificationInbox()
    }

    private func watch(_ browser: InstagramBrowser, waitingForThread: Bool = false) async throws {
        var waitsForThread = waitingForThread
        let previousSnapshot = snapshot
        let previousThread = previousSnapshot?.thread
        let previousBodies = Dictionary((previousSnapshot?.messages ?? []).map { ($0.id, $0.body) },
                                        uniquingKeysWith: { first, _ in first })
        let deadline = ContinuousClock.now + .seconds(18)
        var sawEmptyTranscript = false
        var resetMessageWindow = !waitingForThread
        while !Task.isCancelled {
            if !isFocused && state == .ready {
                try await Task.sleep(for: .milliseconds(350))
                continue
            }
            let result = try? await browser.snapshot()
            try Task.checkCancellation()
            if let result, result.loginRequired {
                browser.suspend()
                stopNotificationPolling()
                state = .loginRequired
                return
            }
            if let result, result.isDirect, result.inboxReady {
                if waitsForThread, let thread = result.thread, thread != previousThread {
                    selectedThread = thread
                    waitsForThread = false
                }
                if !waitsForThread, result.thread == selectedThread {
                    let showsPriorMessages = waitingForThread && state == .connecting && !result.messages.isEmpty
                        && result.messages.allSatisfy { previousBodies[$0.id] == $0.body }
                    let conversationReady = (result.thread == nil || result.threadReady) && !showsPriorMessages
                    // A newly mounted transcript can briefly be empty while Instagram fills it.
                    let showEmpty = state != .connecting || sawEmptyTranscript
                    sawEmptyTranscript = result.threadReady && result.messages.isEmpty
                    if conversationReady && (result.thread == nil || !result.messages.isEmpty || showEmpty) {
                        mergeConversations(from: result)
                        snapshot = result
                        if !loadingOlder {
                            updateMessages(from: result, reset: resetMessageWindow)
                            resetMessageWindow = false
                        }
                        let typingRow = result.conversations.first { $0.id == selected }?.preview
                        remoteTyping = result.thread != nil && (result.remoteTyping || Self.isTyping(typingRow))
                        network = browser.network
                        state = .ready
                        startNotificationPolling(browser)
                    }
                }
            }
            if state == .connecting && ContinuousClock.now >= deadline {
                throw SessionError.unavailable("DM 화면을 불러오지 못했습니다.")
            }
            let delay = state == .connecting ? 300 : (isFocused ? 1700 : 3500)
            try await Task.sleep(for: .milliseconds(delay))
        }
    }

    private static func isTyping(_ preview: String?) -> Bool {
        guard let preview else { return false }
        return preview.range(of: #"^(?:typing|(?:메시지를\s+)?(?:입력|작성)\s*중)[.…\s]*$"#,
                             options: [.regularExpression, .caseInsensitive]) != nil
    }

    func resolveAttachment(_ attachment: MessageAttachment, message: Message) async -> MessageAttachment? {
        guard attachment.requiresResolution else { return attachment }
        guard isFocused, state == .ready, resolvingAttachmentID == nil,
              let browser, let thread = selectedThread else { return nil }
        historyPagination?.cancel()
        resolvingAttachmentID = message.id + ":" + attachment.id
        actionError = nil
        defer { resolvingAttachmentID = nil }
        do {
            let result = try await browser.resolveAttachment(attachment, message: message, thread: thread)
            return isFocused && selectedThread == thread ? result : nil
        } catch {
            actionError = error.localizedDescription
            return nil
        }
    }

    func send(_ text: String, thread: String) async -> Bool {
        guard canSend, thread == selectedThread, let browser else { return false }
        sending = true
        defer { sending = false }
        do {
            try await browser.send(text, thread: thread)
            return true
        } catch {
            actionError = error.localizedDescription
            return false
        }
    }

    func login() {
        guard executable != nil, state != .authenticating else { return }
        stopNotificationPolling()
        pause()
        actionError = nil
        state = .authenticating
        conversations = []
        canLoadMore = false
        farthestInboxPosition = 0
        snapshot = nil
        messages = []
        historyAnchor = nil
        remoteTyping = false
        messageThread = nil
        canLoadOlder = false
        selected = nil
        selectedThread = nil
        network = NetworkStatus()
    }

    func cancelLogin() {
        guard state == .authenticating, !importingSession else { return }
        actionError = nil
        state = .paused
        reload()
    }

    func importSession(_ cookies: [HTTPCookie]) async -> Bool {
        guard state == .authenticating, !importingSession, let executable else { return false }
        importingSession = true
        defer { importingSession = false }
        do {
            let browser = try startBrowser(executable: executable)
            try await browser.importInstagramSession(cookies)
            actionError = nil
            state = .paused
            reload()
            return true
        } catch {
            actionError = error.localizedDescription
            return false
        }
    }

    func shutDown() async {
        stopNotificationPolling()
        pause()
        await browser?.stop()
    }

    private func pause() {
        work?.cancel()
        work = nil
        pagination?.cancel()
        historyPagination?.cancel()
        tabSwitch?.cancel()
        tabSwitch = nil
        browser?.suspend()
        if selectedThread == nil { selected = nil }
        switch state {
        case .ready, .connecting: state = .paused
        default: break
        }
    }

    private func createProfile() throws {
        try FileManager.default.createDirectory(at: profile, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
    }

    private func startBrowser(executable: URL) throws -> InstagramBrowser {
        if let browser { return browser }
        try createProfile()
        let instance = try InstagramBrowser()
        try instance.start(executable: executable, profile: profile)
        instance.onDisconnect = { [weak self, weak instance] in
            guard let self, self.browser === instance else { return }
            self.browser = nil
            self.stopNotificationPolling()
            self.work?.cancel()
            if self.isFocused && self.state != .authenticating {
                self.state = .failed(SessionError.disconnected.localizedDescription)
            }
        }
        browser = instance
        return instance
    }
}

private extension String {
    var nonEmpty: String? { isEmpty ? nil : self }
}


struct InboxNotificationDetector {
    private var previous: [String: Conversation] = [:]
    private var initialized = false
    private var emptySamples = 0

    mutating func update(_ rows: [Conversation], excluding openConversation: String?) -> [Conversation] {
        // A briefly empty virtual list should not alert on all existing messages as it fills in.
        guard !rows.isEmpty else {
            if !initialized {
                emptySamples += 1
                initialized = emptySamples >= 2
            }
            return []
        }
        defer {
            for row in rows where !Self.isTransient(row.preview) { previous[row.id] = row }
            initialized = true
        }
        guard initialized else { return [] }

        return rows.enumerated().compactMap { index, row in
            let preview = row.preview.trimmingCharacters(in: .whitespacesAndNewlines)
            guard row.id != openConversation, row.unread, !preview.isEmpty, !Self.isTransient(preview),
                  preview.range(of: #"^(?:You|회원님|나)\s*:"#,
                                options: [.regularExpression, .caseInsensitive]) == nil else { return nil }
            if let old = previous[row.id] {
                return !old.unread || old.preview != row.preview ? row : nil
            }
            return index < 2 ? row : nil
        }
    }

    private static func isTransient(_ preview: String) -> Bool {
        preview.range(of: #"^\s*(?:typing[.…\s]*|active now|(?:메시지를\s+)?(?:입력|작성)\s*중[.…\s]*|현재 활동 중|.+? 전에 활동)\s*$"#,
                      options: [.regularExpression, .caseInsensitive]) != nil
    }
}
