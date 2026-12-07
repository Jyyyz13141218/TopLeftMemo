import Foundation

enum AIProviderPreset: String, Codable, CaseIterable, Identifiable {
    case deepseek
    case openai
    case gemini
    case custom

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .deepseek: return "DeepSeek API"
        case .openai: return "OpenAI / Codex"
        case .gemini: return "Gemini (OpenAI 兼容)"
        case .custom: return "自定义 OpenAI 兼容"
        }
    }

    var defaultBaseURL: String {
        switch self {
        case .deepseek: return "https://api.deepseek.com/v1"
        case .openai: return "https://api.openai.com/v1"
        case .gemini: return "https://generativelanguage.googleapis.com/v1beta/openai"
        case .custom: return "http://localhost:11434/v1"
        }
    }

    var defaultModel: String {
        switch self {
        case .deepseek: return "deepseek-chat"
        case .openai: return "gpt-4o-mini"
        case .gemini: return "gemini-2.5-flash"
        case .custom: return "qwen2.5:7b"
        }
    }
}

struct AIConfig: Codable, Equatable {
    var provider: AIProviderPreset = .deepseek
    var baseURL: String = AIProviderPreset.deepseek.defaultBaseURL
    var apiKey: String = ""
    var model: String = AIProviderPreset.deepseek.defaultModel

    static func configFileURL() -> URL {
        MemoStore.appSupportDirectory().appendingPathComponent("ai_config.json")
    }

    static func load() -> AIConfig {
        let url = configFileURL()
        guard let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode(AIConfig.self, from: data) else {
            return AIConfig()
        }
        return decoded
    }

    func save() {
        let url = Self.configFileURL()
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        if let data = try? JSONEncoder().encode(self) {
            try? data.write(to: url, options: .atomic)
        }
    }
}

enum SyncMode: String, Codable, CaseIterable, Identifiable {
    case localOnly
    case iCloudDrive
    case githubGist

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .localOnly: return "仅本机存储"
        case .iCloudDrive: return "iCloud Drive（Apple 多端）"
        case .githubGist: return "GitHub Gist（全平台电脑/手机）"
        }
    }
}

struct SyncConfig: Codable, Equatable {
    var mode: SyncMode = .localOnly
    var githubToken: String = ""
    var gistID: String = ""
    var lastSyncedAt: Date?

    static func configFileURL() -> URL {
        MemoStore.appSupportDirectory().appendingPathComponent("sync_config.json")
    }

    static func load() -> SyncConfig {
        let url = configFileURL()
        guard let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode(SyncConfig.self, from: data) else {
            return SyncConfig()
        }
        return decoded
    }

    func save() {
        let url = Self.configFileURL()
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        if let data = try? JSONEncoder().encode(self) {
            try? data.write(to: url, options: .atomic)
        }
    }
}
