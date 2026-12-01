import SwiftUI

@MainActor
final class AISettingsState: ObservableObject {
    @Published var draftConfig: AIConfig

    init(config: AIConfig) {
        self.draftConfig = config
    }
}

struct AISettingsView: View {
    @ObservedObject var aiService: AIService
    @ObservedObject var state: AISettingsState
    let onClose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("多 AI 引擎设置")
                    .font(.headline)
                Spacer()
                Button("完成") {
                    aiService.saveConfig(state.draftConfig)
                    onClose()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }

            Text("除 Antigravity / Codex 等 MCP 客户端实时读写外，也可配置直连 API 用于一键整理。")
                .font(.caption2)
                .foregroundStyle(.secondary)

            Picker("预设", selection: $state.draftConfig.provider) {
                ForEach(AIProviderPreset.allCases) { preset in
                    Text(preset.displayName).tag(preset)
                }
            }
            .onChange(of: state.draftConfig.provider) { _, newValue in
                state.draftConfig.baseURL = newValue.defaultBaseURL
                state.draftConfig.model = newValue.defaultModel
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("Base URL")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                TextField("https://api.deepseek.com/v1", text: $state.draftConfig.baseURL)
                    .textFieldStyle(.roundedBorder)
                    .font(.caption)
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("Model")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                TextField("deepseek-chat", text: $state.draftConfig.model)
                    .textFieldStyle(.roundedBorder)
                    .font(.caption)
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("API Key（仅保存在本地 Application Support）")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                SecureField("sk-...", text: $state.draftConfig.apiKey)
                    .textFieldStyle(.roundedBorder)
                    .font(.caption)
            }

            Spacer(minLength: 0)
        }
        .padding(12)
    }
}
