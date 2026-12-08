import Foundation
import OSLog

enum LoginSession {
    static let trace = Logger(subsystem: "dev.yeonfish.InstagramDM", category: "LoginFlow")

    static func routeForLogging(_ url: URL) -> String? {
        guard url.scheme == "https", let host = url.host, allowsNavigation(host: host) else { return nil }
        let knownSegments: Set<String> = [
            "accounts", "accounts_center", "auth_platform", "challenge", "checkpoint", "code",
            "confirm", "direct", "email", "inbox", "login", "onetap", "passkey", "passkeys",
            "password", "reauth", "reset", "select_method", "two_factor", "two_factor_authentication",
            "verify"
        ]
        let segments = url.pathComponents.dropFirst().filter { $0 != "/" }
        let path = segments.map { knownSegments.contains($0) ? $0 : "…" }.joined(separator: "/")
        let site = host == "instagram.com" || host.hasSuffix(".instagram.com") ? "instagram.com" : "facebook.com"
        return site + "/" + path
    }
    static func allowsNavigation(host: String) -> Bool {
        ["instagram.com", "facebook.com"].contains { host == $0 || host.hasSuffix("." + $0) }
    }

    static func instagramCookies(from cookies: [HTTPCookie]) -> [HTTPCookie] {
        cookies.filter {
            let domain = normalizedDomain($0.domain)
            return (domain == "instagram.com" || domain == "www.instagram.com")
                && ($0.expiresDate.map { $0 > Date() } ?? true)
        }
    }

    static func containsSession(_ cookies: [HTTPCookie]) -> Bool {
        cookies.contains { $0.name == "sessionid" && !$0.value.isEmpty }
    }

    static func chromiumCookie(_ cookie: HTTPCookie) -> Fields? {
        var url = URLComponents()
        url.scheme = "https"
        url.host = normalizedDomain(cookie.domain)
        url.path = cookie.path.hasPrefix("/") ? cookie.path : "/"
        guard let scopeURL = url.url else { return nil }
        var parameters: Fields = [
            "name": cookie.name, "value": cookie.value, "url": scopeURL.absoluteString,
            "path": url.path, "secure": cookie.isSecure, "httpOnly": cookie.isHTTPOnly
        ]
        if cookie.domain.hasPrefix(".") { parameters["domain"] = cookie.domain }
        if let expires = cookie.expiresDate, !cookie.isSessionOnly {
            parameters["expires"] = expires.timeIntervalSince1970
        }
        let sameSite = cookie.properties?[HTTPCookiePropertyKey("SameSite")] as? String
        if let policy = ["strict": "Strict", "lax": "Lax", "none": "None"][sameSite?.lowercased() ?? ""] {
            parameters["sameSite"] = policy
        }
        return parameters
    }

    static func instagramCookieParameters(from cookies: [Fields]) -> [Fields] {
        cookies.compactMap { cookie in
            guard let domain = cookie["domain"] as? String,
                  ["instagram.com", "www.instagram.com"].contains(normalizedDomain(domain)),
                  cookie["partitionKey"] == nil,
                  let path = cookie["path"] as? String, path.hasPrefix("/"),
                  let name = cookie["name"] as? String, let value = cookie["value"] as? String else { return nil }
            var url = URLComponents()
            url.scheme = "https"
            url.host = normalizedDomain(domain)
            url.path = path
            guard let scope = url.url else { return nil }
            var parameters: Fields = ["name": name, "value": value, "url": scope.absoluteString, "path": path]
            if domain.hasPrefix(".") { parameters["domain"] = domain }
            for key in ["secure", "httpOnly"] { parameters[key] = cookie[key] as? Bool }
            if let sameSite = cookie["sameSite"] as? String, ["Strict", "Lax", "None"].contains(sameSite) {
                parameters["sameSite"] = sameSite
            }
            if let expiry = cookie["expires"] as? Double, expiry > 0 {
                guard expiry > Date().timeIntervalSince1970 else { return nil }
                parameters["expires"] = expiry
            }
            return parameters
        }
    }

    private static func normalizedDomain(_ domain: String) -> String {
        domain.hasPrefix(".") ? String(domain.dropFirst()).lowercased() : domain.lowercased()
    }
}
