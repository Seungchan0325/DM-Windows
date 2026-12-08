import Foundation

enum AppLanguage: String {
    case system
    case english = "en"
    case korean = "ko"

    static let preferenceKey = "AppLanguage"

    static var current: AppLanguage {
        UserDefaults.standard.string(forKey: preferenceKey).flatMap(AppLanguage.init(rawValue:)) ?? .system
    }

    var locale: Locale {
        switch self {
        case .system:
            let supported = [Self.english.rawValue, Self.korean.rawValue]
            let preferred = Bundle.preferredLocalizations(from: supported, forPreferences: Locale.preferredLanguages)
            return Locale(identifier: preferred.first ?? Self.english.rawValue)
        case .english, .korean:
            return Locale(identifier: rawValue)
        }
    }

    func text(_ resource: LocalizedStringResource) -> String {
        var resource = resource
        resource.locale = locale
        return String(localized: resource)
    }
}
