import SwiftUI
import WebKit

struct InstagramLoginView: View {
    @ObservedObject var model: InboxModel
    @State private var pageError: String?
    @State private var attempt = UUID()
    @State private var website = "www.instagram.com"

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: "lock").foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Log In to Instagram").font(.headline)
                    Text(website).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if model.importingSession { ProgressView().controlSize(.small) }
                Button("Use a Passkey…") {
                    pageError = nil
                    model.beginChromiumLogin()
                }
                    .disabled(model.importingSession || model.showingChromiumLogin)
                Button("Cancel") { model.cancelLogin() }.disabled(model.importingSession)
            }
            .padding(14)
            Divider()
            if let error = pageError ?? model.actionError {
                HStack {
                    Text(error).font(.callout)
                    Spacer()
                    Button("Reload Page") {
                        pageError = nil
                        model.actionError = nil
                        attempt = UUID()
                    }
                    .disabled(model.importingSession)
                }
                .padding(12)
                Divider()
            }
            if model.showingChromiumLogin {
                VStack(spacing: 12) {
                    ProgressView().controlSize(.small)
                    Text("Complete sign-in in the Chromium window.")
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                InstagramLoginPage(
                    onSession: { await model.importSession($0) },
                    onFailure: { pageError = $0 },
                    onHost: { website = $0 }
                )
                .id(attempt)
            }
        }
    }
}

private struct InstagramLoginPage: NSViewRepresentable {
    let onSession: @MainActor ([HTTPCookie]) async -> Bool
    let onFailure: @MainActor (String) -> Void
    let onHost: @MainActor (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onSession: onSession, onFailure: onFailure, onHost: onHost)
    }

    func makeNSView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        context.coordinator.observeRouteChanges(in: view)
        let start = InstagramBrowser.origin.appending(path: "/direct/inbox/")
        if let route = LoginSession.routeForLogging(start) {
            LoginSession.trace.notice("Login started: \(route, privacy: .public)")
        }
        view.load(URLRequest(url: start))
        return view
    }

    func updateNSView(_ view: WKWebView, context: Context) {}

    static func dismantleNSView(_ view: WKWebView, coordinator: Coordinator) {
        coordinator.active = false
        coordinator.routeObservation?.invalidate()
        view.stopLoading()
        view.navigationDelegate = nil
        view.uiDelegate = nil
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let onSession: @MainActor ([HTTPCookie]) async -> Bool
        let onFailure: @MainActor (String) -> Void
        let onHost: @MainActor (String) -> Void
        var active = true
        var routeObservation: NSKeyValueObservation?
        private var importing = false
        private var lastRoute: String?
        private var requestedInboxAfterLogin = false

        init(onSession: @escaping @MainActor ([HTTPCookie]) async -> Bool,
             onFailure: @escaping @MainActor (String) -> Void,
             onHost: @escaping @MainActor (String) -> Void) {
            self.onSession = onSession
            self.onFailure = onFailure
            self.onHost = onHost
        }

        func observeRouteChanges(in view: WKWebView) {
            routeObservation = view.observe(\.url, options: [.new]) { [weak self] _, change in
                let url = change.newValue ?? nil
                DispatchQueue.main.async {
                    self?.recordRoute(url)
                }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            if action.targetFrame?.isMainFrame == false { return .allow }
            guard let url = action.request.url, url.scheme == "https", let host = url.host,
                  LoginSession.allowsNavigation(host: host) else {
                onFailure(AppLanguage.current.text("This window can only open Instagram and Meta login pages."))
                return .cancel
            }
            return .allow
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if action.targetFrame == nil { webView.load(action.request) }
            return nil
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            if let host = webView.url?.host { onHost(host) }
            recordRoute(webView.url)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            recordRoute(webView.url)
            guard active, !importing, let url = webView.url,
                  url.scheme == "https", url.host == InstagramBrowser.origin.host else { return }
            let inbox = InstagramBrowser.origin.appending(path: "/direct/inbox/")
            let isInbox = url.path == inbox.path || url.path == inbox.path + "/"
            let isPostLoginLanding = url.path == "/" || url.path == "/accounts/onetap" || url.path.hasPrefix("/accounts/onetap/")
            guard isInbox || (isPostLoginLanding && !requestedInboxAfterLogin) else { return }
            importing = true
            Task {
                defer { importing = false }
                let cookies = await webView.configuration.websiteDataStore.httpCookieStore.allCookies()
                guard active, webView.url == url else { return }
                let session = LoginSession.instagramCookies(from: cookies)
                guard LoginSession.containsSession(session) else { return }
                if !isInbox {
                    requestedInboxAfterLogin = true
                    webView.load(URLRequest(url: inbox))
                    return
                }
                LoginSession.trace.notice("Authenticated inbox reached in WebKit")
                if await onSession(session) {
                    LoginSession.trace.notice("Instagram session accepted by Chromium cookie store")
                }
            }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            showLoadFailure(error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            showLoadFailure(error)
        }

        private func recordRoute(_ url: URL?) {
            guard active, let url, let route = LoginSession.routeForLogging(url), route != lastRoute else { return }
            lastRoute = route
            LoginSession.trace.notice("Page route: \(route, privacy: .public)")
        }

        private func showLoadFailure(_ error: Error) {
            let failure = error as NSError
            guard active, !(failure.domain == NSURLErrorDomain && failure.code == NSURLErrorCancelled),
                  !(failure.domain == "WebKitErrorDomain" && failure.code == 102) else { return }
            onFailure(AppLanguage.current.text("Could not load the Instagram login page."))
        }
    }
}
