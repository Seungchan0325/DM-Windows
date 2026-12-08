import Foundation

@MainActor
final class ChromiumLogin {
    private let devTools = DevTools()

    func authenticate(in executable: URL, profile: URL) async throws -> [Fields]? {
        let inbox = InstagramBrowser.origin.appending(path: "/direct/inbox/")
        try devTools.start(executable: executable, profile: profile, loginURL: inbox)
        do {
            let cookies = try await waitForInbox(inbox)
            await devTools.stop()
            return cookies
        } catch {
            await devTools.stop()
            throw error
        }
    }

    private func waitForInbox(_ inbox: URL) async throws -> [Fields]? {
        var sawWindow = false
        var requestedInbox = Set<String>()
        let deadline = ContinuousClock.now + .seconds(15)
        while devTools.connected {
            try Task.checkCancellation()
            let targets = try await devTools.call("Target.getTargets")["targetInfos"] as? [Fields] ?? []
            let pages = targets.filter { $0["type"] as? String == "page" }
            if pages.isEmpty {
                if sawWindow { return nil }
                if ContinuousClock.now >= deadline { throw SessionError.unavailable("Could not open the Chromium login window.") }
            } else {
                sawWindow = true
            }
            for page in pages {
                guard let target = page["targetId"] as? String,
                      let address = page["url"] as? String, let url = URL(string: address),
                      url.scheme == "https", url.host == inbox.host else { continue }
                let onInbox = url.path == "/direct/inbox" || url.path == "/direct/inbox/"
                let onLanding = ["/", "/accounts/onetap", "/accounts/onetap/"].contains(url.path)
                guard onInbox || (onLanding && !requestedInbox.contains(target)) else { continue }
                if let cookies = try await sessionCookies(target: target, inbox: inbox, redirect: onLanding) {
                    if onInbox { return cookies }
                    requestedInbox.insert(target)
                }
            }
            try await Task.sleep(for: .milliseconds(600))
        }
        return nil
    }

    private func sessionCookies(target: String, inbox: URL, redirect: Bool) async throws -> [Fields]? {
        guard let session = try await devTools.call("Target.attachToTarget", ["targetId": target, "flatten": true])["sessionId"] as? String else {
            return nil
        }
        defer { devTools.post("Target.detachFromTarget", ["sessionId": session]) }
        let response = try await devTools.call("Network.getCookies", ["urls": [inbox.absoluteString]], session: session)
        let cookies = LoginSession.instagramCookieParameters(from: response["cookies"] as? [Fields] ?? [])
        guard cookies.contains(where: { $0["name"] as? String == "sessionid" && ($0["value"] as? String)?.isEmpty == false }) else {
            return nil
        }
        if redirect { _ = try await devTools.call("Page.navigate", ["url": inbox.absoluteString], session: session) }
        return cookies
    }
}
