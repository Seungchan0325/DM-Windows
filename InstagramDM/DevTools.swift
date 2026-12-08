import Darwin
import Foundation

typealias Fields = [String: Any]

enum SessionError: LocalizedError {
    case browserMissing, disconnected, timedOut(String), protocolError(String), paused
    case unavailable(LocalizedStringResource)

    var errorDescription: String? {
        switch self {
        case .browserMissing: return AppLanguage.current.text("Could not find the Chromium executable.")
        case .disconnected: return AppLanguage.current.text("The Chromium connection closed.")
        case .timedOut(let command): return AppLanguage.current.text("Chromium timed out (\(command)).")
        case .protocolError(let message): return message
        case .paused: return AppLanguage.current.text("InstagramDM will reconnect when its window is active.")
        case .unavailable(let message): return AppLanguage.current.text(message)
        }
    }
}

@MainActor
final class DevTools {
    private let process = Process()
    private let input = Pipe()
    private let output = Pipe()
    private var buffer = Data()
    private var nextID = 0
    private var pending: [Int: CheckedContinuation<Fields, Error>] = [:]
    private(set) var connected = false
    var onEvent: ((Fields) -> Void)?
    var onDisconnect: (() -> Void)?

    func start(executable: URL, profile: URL, loginURL: URL? = nil) throws {
        process.executableURL = URL(fileURLWithPath: "/bin/sh")
        // Chrome reads CDP from fd 3 and writes NUL-delimited responses to fd 4.
        process.arguments = [
            "-c", "exec \"$@\" 3<&0 4>&1 </dev/null >/dev/null", "instagramdm-chromium",
            executable.path, "--remote-debugging-pipe",
            "--user-data-dir=\(profile.path)", "--no-first-run", "--no-default-browser-check",
            "--disable-background-networking", "--disable-sync"
        ]
        if let loginURL {
            process.arguments?.append(loginURL.absoluteString)
        } else {
            process.arguments?.append(contentsOf: ["--headless=new", "--disable-extensions",
                                                    "--window-size=1280,900", "about:blank"])
        }
        _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        process.standardInput = input
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            DispatchQueue.main.async {
                guard let self else { return }
                if data.isEmpty { self.disconnect() } else { self.receive(data) }
            }
        }
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { self?.disconnect() }
        }
        do {
            try process.run()
            try? input.fileHandleForReading.close()
            try? output.fileHandleForWriting.close()
            connected = true
        } catch {
            output.fileHandleForReading.readabilityHandler = nil
            throw error
        }
    }

    func call(_ method: String, _ params: Fields = [:], session: String? = nil) async throws -> Fields {
        try await withCheckedThrowingContinuation { continuation in
            nextID += 1
            let id = nextID
            pending[id] = continuation
            do {
                try write(method, params, id: id, session: session)
            } catch {
                pending.removeValue(forKey: id)?.resume(throwing: error)
                return
            }
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(12))
                self?.pending.removeValue(forKey: id)?.resume(throwing: SessionError.timedOut(method))
            }
        }
    }

    func post(_ method: String, _ params: Fields = [:], session: String? = nil) {
        nextID += 1
        try? write(method, params, id: nextID, session: session)
    }

    func stop() async {
        onDisconnect = nil
        post("Browser.close")
        // Closing stdin also lets Chrome exit if it can no longer process commands.
        try? input.fileHandleForWriting.close()
        for _ in 0..<40 where process.isRunning {
            try? await Task.sleep(for: .milliseconds(50))
        }
        if process.isRunning {
            process.terminate()
            for _ in 0..<40 where process.isRunning {
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
        disconnect()
    }

    private func write(_ method: String, _ params: Fields, id: Int, session: String?) throws {
        guard connected else { throw SessionError.disconnected }
        var message: Fields = ["id": id, "method": method, "params": params]
        message["sessionId"] = session
        var data = try JSONSerialization.data(withJSONObject: message)
        data.append(0)
        try input.fileHandleForWriting.write(contentsOf: data)
    }

    private func receive(_ data: Data) {
        guard connected else { return }
        buffer.append(data)
        var start = buffer.startIndex
        while let end = buffer[start...].firstIndex(of: 0) {
            let packet = buffer[start..<end]
            start = buffer.index(after: end)
            guard let message = (try? JSONSerialization.jsonObject(with: packet)) as? Fields else { continue }
            if let id = message["id"] as? Int {
                guard let reply = pending.removeValue(forKey: id) else { continue }
                if let error = message["error"] as? Fields {
                    let message = error["message"] as? String
                    reply.resume(throwing: message.map(SessionError.protocolError)
                        ?? SessionError.unavailable("Chromium command failed."))
                } else {
                    reply.resume(returning: message["result"] as? Fields ?? [:])
                }
            } else {
                onEvent?(message)
            }
        }
        buffer.removeSubrange(..<start)
    }

    private func disconnect() {
        guard connected else { return }
        connected = false
        output.fileHandleForReading.readabilityHandler = nil
        try? input.fileHandleForWriting.close()
        let calls = pending.values
        pending.removeAll()
        calls.forEach { $0.resume(throwing: SessionError.disconnected) }
        onDisconnect?()
    }
}
