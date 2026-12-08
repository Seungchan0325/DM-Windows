import Foundation

struct Conversation: Identifiable, Decodable, Equatable {
    let id: String
    let threadID: String?
    let name: String
    let preview: String
    let unread: Bool
    let scrollPosition: Double?
    let avatarURL: URL?
}

struct MessageAttachment: Identifiable, Decodable, Equatable {
    enum Kind: String, Decodable {
        case image, sticker, story, video, audio, reel, share, file
    }

    let id: String
    let kind: Kind
    let thumbnailURL: URL?
    let sourceURL: URL?
    let title: String?
    let requiresResolution: Bool

    func resolved(to url: URL) -> MessageAttachment {
        MessageAttachment(id: id, kind: kind, thumbnailURL: thumbnailURL,
                          sourceURL: url, title: title, requiresResolution: false)
    }
}

struct Message: Identifiable, Decodable, Equatable {
    let id: String
    let itemID: String?
    let body: String
    let attachments: [MessageAttachment]
    let readers: [String]
    let seen: Bool
    let author: String?
    let avatarURL: URL?
    let outgoing: Bool
    let historyOffset: Double
}

extension Message {
    static func prependHistory(_ window: [Message], to cached: [Message]) -> [Message] {
        let known = Set(cached.map(\.id))
        var added = Set<String>()
        let older = window.prefix(while: { !known.contains($0.id) })
            .filter { added.insert($0.id).inserted }
        return older + cached
    }

    // Preserve the order of cached rows, aligning each new batch at its overlapping messages.
    static func mergeWindow(_ window: [Message], into cached: [Message], towardHistory: Bool) -> [Message] {
        var seen = Set<String>()
        let incoming = window.filter { seen.insert($0.id).inserted }
        guard !cached.isEmpty else { return incoming }

        let known = Set(cached.map(\.id))
        var before: [String: [Message]] = [:]
        var updates: [String: Message] = [:]
        var pending: [Message] = []
        var lastMatch: String?
        for message in incoming {
            if known.contains(message.id) {
                before[message.id] = pending
                updates[message.id] = message
                pending.removeAll(keepingCapacity: true)
                lastMatch = message.id
            } else {
                pending.append(message)
            }
        }

        guard let lastMatch else {
            return towardHistory ? incoming + cached : cached + incoming
        }
        return cached.flatMap { message in
            (before[message.id] ?? []) + [updates[message.id] ?? message]
                + (message.id == lastMatch ? pending : [])
        }
    }
}

struct Snapshot: Decodable, Equatable {
    let loginRequired: Bool
    let isDirect: Bool
    let inboxReady: Bool
    let threadReady: Bool
    let remoteTyping: Bool
    let thread: String?
    let title: String
    let threadAvatarURL: URL?
    let canSend: Bool
    let conversations: [Conversation]
    let inboxScrollTop: Double
    let inboxCanAdvance: Bool
    let messages: [Message]
    let historyOffset: Double
    let historyExtent: Double
}

struct NetworkStatus: Equatable {
    var responses = 0
    var incomingFrames = 0
    var readersByThread: [String: [String: Set<String>]] = [:]
}

@MainActor
final class InstagramBrowser {
    static let origin = URL(string: "https://www.instagram.com")!
    private let devTools = DevTools()
    private let script: String
    private var generation = 0
    private var target: String?
    private var blankTarget: String?
    private var notificationSession: String?
    private var session: String?
    private var directResponses: Set<String> = []
    private var websocketIDs: Set<String> = []
    private var resolvingVideo = false
    private var videoResponseURL: URL?
    private(set) var network = NetworkStatus()
    var onDisconnect: (() -> Void)?

    init() throws {
        guard let source = Bundle.main.url(forResource: "DMPage", withExtension: "js") else {
            throw SessionError.unavailable("DM 화면 파서가 앱에 포함되지 않았습니다.")
        }
        script = try String(contentsOf: source, encoding: .utf8)
        devTools.onEvent = { [weak self] in self?.observe($0) }
        devTools.onDisconnect = { [weak self] in self?.onDisconnect?() }
    }

    func start(executable: URL, profile: URL) throws {
        try devTools.start(executable: executable, profile: profile)
    }

    func open(_ url: URL) async throws {
        suspend()
        let opening = generation
        guard let id = try await devTools.call("Target.createTarget", ["url": "about:blank"])["targetId"] as? String else {
            throw SessionError.disconnected
        }
        guard opening == generation else {
            devTools.post("Target.closeTarget", ["targetId": id])
            throw SessionError.paused
        }
        target = id
        do {
            guard let attached = try await devTools.call("Target.attachToTarget", [
                "targetId": id, "flatten": true
            ])["sessionId"] as? String else { throw SessionError.disconnected }
            guard opening == generation else { throw SessionError.paused }
            session = attached
            if blankTarget == nil {
                let targets = try await devTools.call("Target.getTargets")["targetInfos"] as? [Fields] ?? []
                guard opening == generation else { throw SessionError.paused }
                blankTarget = targets.first {
                    $0["type"] as? String == "page" && $0["url"] as? String == "about:blank"
                        && $0["targetId"] as? String != id
                }?["targetId"] as? String
                if blankTarget == nil {
                    let placeholder = try await devTools.call("Target.createTarget", ["url": "about:blank", "background": true])
                    guard opening == generation else { throw SessionError.paused }
                    blankTarget = placeholder["targetId"] as? String
                }
            }
            _ = try await command("Page.enable")
            _ = try await command("Network.enable", ["maxTotalBufferSize": 4_000_000, "maxResourceBufferSize": 600_000])
            let result = try await command("Page.navigate", ["url": url.absoluteString])
            if let error = result["errorText"] as? String { throw SessionError.protocolError(error) }
        } catch {
            if opening == generation { suspend() }
            throw error
        }
    }

    func suspend() {
        generation += 1
        if let target { devTools.post("Target.closeTarget", ["targetId": target]) }
        target = nil
        session = nil
        directResponses.removeAll()
        websocketIDs.removeAll()
        network = NetworkStatus()
    }

    func stop() async {
        suspend()
        await devTools.stop()
    }

    func importInstagramSession(_ cookies: [HTTPCookie]) async throws {
        let instagram = LoginSession.instagramCookies(from: cookies)
        guard LoginSession.containsSession(instagram) else {
            throw SessionError.unavailable("Instagram 세션을 찾을 수 없습니다.")
        }
        let parameters = instagram.compactMap(LoginSession.chromiumCookie)
        guard parameters.count == instagram.count else {
            throw SessionError.unavailable("Instagram 쿠키 범위를 확인하지 못했습니다.")
        }
        do {
            _ = try await devTools.call("Storage.setCookies", ["cookies": parameters])
        } catch {
            throw SessionError.unavailable("Instagram 세션을 Chromium에 연결하지 못했습니다.")
        }
    }

    func snapshot() async throws -> Snapshot {
        guard let fields = try await evaluate("(\(script)).snapshot()") as? Fields else {
            throw SessionError.unavailable("DM 화면을 읽는 중입니다.")
        }
        return try JSONDecoder().decode(Snapshot.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    func notificationInbox() async throws -> [Conversation]? {
        guard let target = blankTarget else { return nil }
        if notificationSession == nil {
            let result = try await devTools.call("Target.attachToTarget", ["targetId": target, "flatten": true])
            guard target == blankTarget, let attached = result["sessionId"] as? String else { return nil }
            notificationSession = attached
            do {
                _ = try await devTools.call("Fetch.enable", ["patterns": [
                    ["urlPattern": "https://www.instagram.com/direct/t/*", "resourceType": "Document"]
                ]], session: attached)
                guard target == blankTarget else { return nil }
                let opened = try await devTools.call("Page.navigate", [
                    "url": Self.origin.appending(path: "/direct/inbox/").absoluteString
                ], session: attached)
                if let error = opened["errorText"] as? String { throw SessionError.protocolError(error) }
            } catch {
                if target == blankTarget { closeNotificationInbox() }
                throw error
            }
        }
        guard let inbox = notificationSession else { return nil }
        let result = try await devTools.call("Runtime.evaluate", [
            "expression": "(\(script)).notificationInbox()", "returnByValue": true
        ], session: inbox)
        guard inbox == notificationSession,
              let fields = (result["result"] as? Fields)?["value"] as? Fields,
              let rows = fields["conversations"] as? [Fields] else { return nil }
        return try JSONDecoder().decode([Conversation].self, from: JSONSerialization.data(withJSONObject: rows))
    }

    func closeNotificationInbox() {
        if let blankTarget { devTools.post("Target.closeTarget", ["targetId": blankTarget]) }
        blankTarget = nil
        notificationSession = nil
    }

    func setConversationVisible(_ visible: Bool) async throws {
        guard let target, let destination = visible ? target : blankTarget else { throw SessionError.paused }
        if !visible {
            // Stop the open conversation before letting the inbox receive in the foreground tab.
            _ = try await command("Page.setWebLifecycleState", ["state": "frozen"])
        }
        try Task.checkCancellation()
        guard target == self.target else { throw SessionError.paused }
        _ = try await devTools.call("Target.activateTarget", ["targetId": destination])
        if visible, target == self.target {
            _ = try await command("Page.setWebLifecycleState", ["state": "active"])
        }
    }

    func scrollInbox(from position: Double, advance: Bool = true) async throws -> Bool {
        let result = try await evaluate("""
        location.origin === 'https://www.instagram.com' && location.pathname.startsWith('/direct/') &&
        (\(script)).scrollInbox(\(position), \(advance))
        """)
        return result as? Bool == true
    }

    func activateConversation(_ conversation: Conversation) async throws {
        let key = String(decoding: try JSONEncoder().encode(conversation.id), as: UTF8.self)
        let expression = """
        location.origin === 'https://www.instagram.com' && location.pathname.startsWith('/direct/') &&
        (\(script)).activateConversation(\(key))
        """
        if try await evaluate(expression) as? Bool == true { return }
        if let position = conversation.scrollPosition {
            _ = try await scrollInbox(from: position, advance: false)
            for _ in 0..<8 {
                try await Task.sleep(for: .milliseconds(200))
                if try await evaluate(expression) as? Bool == true { return }
            }
        }
        throw SessionError.unavailable("대화 목록이 바뀌었습니다. 새로 고침한 뒤 다시 선택해 주세요.")
    }

    func scrollHistory(thread: String, to offset: Double? = nil) async throws -> Bool {
        let expected = String(decoding: try JSONEncoder().encode(thread), as: UTF8.self)
        let position = offset.map { String($0) } ?? "null"
        return try await evaluate("""
        location.origin === 'https://www.instagram.com' && location.pathname.split('/')[3] === \(expected) &&
        (\(script)).scrollHistory(\(position))
        """) as? Bool == true
    }

    func resolveAttachment(_ attachment: MessageAttachment, message: Message, thread: String) async throws -> MessageAttachment {
        guard attachment.requiresResolution, let session else { return attachment }
        let messageKey = String(decoding: try JSONEncoder().encode(message.id), as: UTF8.self)
        let id = String(decoding: try JSONEncoder().encode(attachment.id), as: UTF8.self)
        let expected = String(decoding: try JSONEncoder().encode(thread), as: UTF8.self)
        resolvingVideo = attachment.kind == .video
        videoResponseURL = nil
        defer {
            resolvingVideo = false
            videoResponseURL = nil
        }
        do {
            let click = """
            location.origin === 'https://www.instagram.com' && location.pathname.split('/')[3] === \(expected) &&
            (\(script)).activateAttachment(\(messageKey), \(id))
            """
            var opened = try await evaluate(click) as? Bool == true
            if !opened, message.historyOffset > 0 {
                _ = try await scrollHistory(thread: thread, to: message.historyOffset)
                for _ in 0..<6 where !opened {
                    try await Task.sleep(for: .milliseconds(150))
                    opened = try await evaluate(click) as? Bool == true
                }
            }
            guard opened else {
                throw SessionError.unavailable("첨부를 다시 찾지 못했습니다.")
            }
            for _ in 0..<30 {
                try await Task.sleep(for: .milliseconds(120))
                let expression = attachment.kind == .reel ? "location.href"
                    : "document.querySelector('video')?.currentSrc || null"
                let value = try await evaluate(expression) as? String
                let url = value.flatMap(URL.init(string:))
                let resolved = attachment.kind == .reel
                    ? url.flatMap(verifiedInstagramPost)
                    : url.flatMap(verifiedVideo) ?? (value != nil ? videoResponseURL : nil)
                if let resolved {
                    await closeAttachmentViewer(session: session, thread: thread)
                    return attachment.resolved(to: resolved)
                }
            }
            throw SessionError.unavailable("Instagram에서 첨부 주소를 확인하지 못했습니다.")
        } catch {
            await closeAttachmentViewer(session: session, thread: thread)
            throw error
        }
    }

    private func closeAttachmentViewer(session: String, thread: String) async {
        guard session == self.session else { return }
        _ = try? await command("Input.dispatchKeyEvent", [
            "type": "rawKeyDown", "key": "Escape", "code": "Escape", "windowsVirtualKeyCode": 27
        ])
        _ = try? await command("Input.dispatchKeyEvent", [
            "type": "keyUp", "key": "Escape", "code": "Escape", "windowsVirtualKeyCode": 27
        ])
        try? await Task.sleep(for: .milliseconds(100))
        guard session == self.session,
              let path = (try? await evaluate("location.pathname")) as? String,
              path.split(separator: "/").dropFirst(2).first != Substring(thread) else { return }
        let url = Self.origin.appending(path: "/direct/t/\(thread)/")
        _ = try? await command("Page.navigate", ["url": url.absoluteString])
    }

    private func verifiedInstagramPost(_ url: URL) -> URL? {
        guard url.scheme == "https", url.host == "www.instagram.com",
              let segment = url.path.split(separator: "/").first,
              ["p", "reel", "reels"].contains(String(segment)),
              url.path.split(separator: "/").count == 2 else { return nil }
        var canonical = URLComponents(url: url, resolvingAgainstBaseURL: false)
        canonical?.query = nil
        canonical?.fragment = nil
        return canonical?.url
    }

    private func verifiedVideo(_ url: URL) -> URL? {
        guard url.scheme == "https", let host = url.host,
              ["cdninstagram.com", "fbcdn.net"].contains(where: { host == $0 || host.hasSuffix("." + $0) }) else {
            return nil
        }
        var resource = URLComponents(url: url, resolvingAgainstBaseURL: false)
        if let query = resource?.percentEncodedQuery {
            // Instagram's player asks for byte ranges in the query. AVPlayer requests its own ranges.
            resource?.percentEncodedQuery = query.split(separator: "&").filter {
                !$0.hasPrefix("bytestart=") && !$0.hasPrefix("byteend=")
            }.joined(separator: "&")
        }
        return resource?.url
    }

    func send(_ message: String, thread: String) async throws {
        let expected = String(decoding: try JSONEncoder().encode(thread), as: UTF8.self)
        let ready = try await evaluate("""
        (() => {
            const field = (\(script)).composer();
            if (location.origin !== 'https://www.instagram.com' ||
                location.pathname.split('/')[3] !== \(expected) || !field) return false;
            field.focus();
            return document.activeElement === field && !field.textContent.trim();
        })()
        """)
        guard ready as? Bool == true else {
            throw SessionError.unavailable("메시지 입력란을 사용할 수 없습니다.")
        }
        _ = try await command("Input.insertText", ["text": message])
        let canSubmit = try await evaluate("""
        location.origin === 'https://www.instagram.com' &&
        location.pathname.split('/')[3] === \(expected) &&
        document.activeElement === (\(script)).composer()
        """)
        guard canSubmit as? Bool == true else {
            throw SessionError.unavailable("전송 전에 대화가 바뀌었습니다.")
        }
        _ = try await command("Input.dispatchKeyEvent", [
            "type": "rawKeyDown", "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13
        ])
        _ = try? await command("Input.dispatchKeyEvent", [
            "type": "keyUp", "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13
        ])
    }

    private func evaluate(_ expression: String) async throws -> Any? {
        let response = try await command("Runtime.evaluate", ["expression": expression, "returnByValue": true])
        if response["exceptionDetails"] != nil {
            throw SessionError.unavailable("DM 화면 구조를 읽지 못했습니다.")
        }
        return (response["result"] as? Fields)?["value"]
    }

    private func command(_ method: String, _ params: Fields = [:]) async throws -> Fields {
        guard let session else { throw SessionError.paused }
        let result = try await devTools.call(method, params, session: session)
        guard session == self.session else { throw SessionError.paused }
        return result
    }

    private func observe(_ event: Fields) {
        if let inbox = notificationSession, event["sessionId"] as? String == inbox,
           event["method"] as? String == "Fetch.requestPaused",
           let params = event["params"] as? Fields, let id = params["requestId"] as? String {
            devTools.post("Fetch.failRequest", ["requestId": id, "errorReason": "BlockedByClient"], session: inbox)
            return
        }
        guard let session, event["sessionId"] as? String == session,
              let params = event["params"] as? Fields, let id = params["requestId"] as? String else { return }
        switch event["method"] as? String {
        case "Network.responseReceived":
            if resolvingVideo, videoResponseURL == nil, let response = params["response"] as? Fields,
               (response["mimeType"] as? String)?.hasPrefix("video/") == true,
               let url = (response["url"] as? String).flatMap(URL.init(string:)) {
                videoResponseURL = verifiedVideo(url)
            }
            guard let response = params["response"] as? Fields,
                  let url = (response["url"] as? String).flatMap(URL.init(string:)),
                  url.host == "www.instagram.com", url.path.hasPrefix("/api/v1/direct_v2/"),
                  (response["mimeType"] as? String)?.contains("json") == true else { return }
            directResponses.insert(id)
            network.responses += 1
        case "Network.loadingFinished":
            guard directResponses.remove(id) != nil,
                  (params["encodedDataLength"] as? Double ?? 0) <= 600_000 else { return }
            Task { [weak self] in await self?.parseResponse(id: id, session: session) }
        case "Network.loadingFailed":
            directResponses.remove(id)
        case "Network.webSocketCreated":
            guard let url = (params["url"] as? String).flatMap(URL.init(string:)), let host = url.host,
                  host == "instagram.com" || host.hasSuffix(".instagram.com") else { return }
            websocketIDs.insert(id)
        case "Network.webSocketFrameReceived":
            if websocketIDs.contains(id) { network.incomingFrames += 1 }
        case "Network.webSocketClosed":
            websocketIDs.remove(id)
        default:
            break
        }
    }

    private func parseResponse(id: String, session: String) async {
        guard let result = try? await devTools.call("Network.getResponseBody", ["requestId": id], session: session),
              self.session == session, let body = result["body"] as? String,
              body.utf8.count <= 600_000 else { return }
        let data = result["base64Encoded"] as? Bool == true ? Data(base64Encoded: body) : Data(body.utf8)
        guard let data, let payload = (try? JSONSerialization.jsonObject(with: data)) as? Fields else { return }
        let threads = (payload["inbox"] as? Fields)?["threads"] as? [Fields]
            ?? (payload["thread"] as? Fields).map { [$0] } ?? []
        for thread in threads {
            let users = thread["users"] as? [Fields] ?? []
            guard let threadID = thread["thread_id"] as? String,
                  let seen = thread["last_seen_at"] as? Fields else { continue }
            var readers: [String: Set<String>] = [:]
            for user in users {
                guard let id = user["pk"] as? String ?? (user["pk"] as? NSNumber)?.stringValue,
                      let username = user["username"] as? String,
                      let receipt = seen[id] as? Fields, let item = receipt["item_id"] as? String else { continue }
                readers[item, default: []].insert(username)
            }
            network.readersByThread[threadID] = readers
        }
    }
}
