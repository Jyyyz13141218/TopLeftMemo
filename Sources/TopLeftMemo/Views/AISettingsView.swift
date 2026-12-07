import SwiftUI

enum SettingsTab: String, CaseIterable, Identifiable {
    case ai = "AI 引擎"
    case sync = "多端同步"

    var id: String { rawValue }
}

@MainActor
final class AISettingsState: ObservableObject {
    @Published var activeTab: SettingsTab = .ai
    @Published var draftAIConfig: AIConfig
    @Published var draftSyncConfig: SyncConfig

    init(aiConfig: AIConfig, syncConfig: SyncConfig) {
        self.draftAIConfig = aiConfig
        self.draftSyncConfig = syncConfig
    }
}

struct AISettingsView: View {
    @ObservedObject var aiService: AIService
    @ObservedObject var syncService: SyncService
    @ObservedObject var store: MemoStore
    @ObservedObject var state: AISettingsState
    let onClose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Picker("", selection: $state.activeTab) {
                    ForEach(SettingsTab.allCases) { tab in
                        Text(tab.rawValue).tag(tab)
                    }
                }
                .labelsHidden()
                .pickerStyle(.segmented)
                .frame(width: 180)

                Spacer()

                Button("保存并关闭") {
                    aiService.saveConfig(state.draftAIConfig)
                    syncService.saveConfig(state.draftSyncConfig, store: store)
                    onClose()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }

            if state.activeTab == .ai {
                aiTabContent
            } else {
                syncTabContent
            }

            Spacer(minLength: 0)
        }
        .padding(12)
    }

    private var aiTabContent: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("除 Antigravity / Codex MCP 联动外，可配置直连 API 一键整理优先级。")
                .font(.caption2)
                .foregroundStyle(.secondary)

            Picker("预设", selection: $state.draftAIConfig.provider) {
                ForEach(AIProviderPreset.allCases) { preset in
                    Text(preset.displayName).tag(preset)
                }
            }
            .onChange(of: state.draftAIConfig.provider) { _, newValue in
                state.draftAIConfig.baseURL = newValue.defaultBaseURL
                state.draftAIConfig.model = newValue.defaultModel
            }

            VStack(alignment: .leading, spacing: 3) {
                Text("Base URL")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                TextField("https://api.deepseek.com/v1", text: $state.draftAIConfig.baseURL)
                    .textFieldStyle(.roundedBorder)
                    .font(.caption)
            }

            VStack(alignment: .leading, spacing: 3) {
                Text("Model")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                TextField("deepseek-chat", text: $state.draftAIConfig.model)
                    .textFieldStyle(.roundedBorder)
                    .font(.caption)
            }

            VStack(alignment: .leading, spacing: 3) {
                Text("API Key（仅保存在本地 Application Support）")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                SecureField("sk-...", text: $state.draftAIConfig.apiKey)
                    .textFieldStyle(.roundedBorder)
                    .font(.caption)
            }
        }
    }

    private var syncTabContent: some View {
        VStack(alignment: .leading, spacing: 8) {
            Picker("同步方式", selection: $state.draftSyncConfig.mode) {
                ForEach(SyncMode.allCases) { mode in
                    Text(mode.displayName).tag(mode)
                }
            }

            if state.draftSyncConfig.mode == .iCloudDrive {
                Text("将 memos.json 存储在 iCloud Drive/TopLeftMemo/，同一 Apple ID 的 Mac 与 iPhone 文件 App 自动同步。")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            } else if state.draftSyncConfig.mode == .githubGist {
                Text("使用同一 GitHub 账号的私有 Gist 双向合并，可在任意电脑和手机浏览器（打开 web/index.html）实时查看与编辑。")
                    .font(.caption2)
                    .foregroundStyle(.secondary)

                VStack(alignment: .leading, spacing: 3) {
                    Text("GitHub Token（需勾选 gist 权限）")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    SecureField("ghp_...", text: $state.draftSyncConfig.githubToken)
                        .textFieldStyle(.roundedBorder)
                        .font(.caption)
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text("Gist ID（首次留空自动创建，其他设备填同一 ID）")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    TextField("自动生成或粘贴已有 Gist ID", text: $state.draftSyncConfig.gistID)
                        .textFieldStyle(.roundedBorder)
                        .font(.caption)
                }

                HStack {
                    Button {
                        syncService.saveConfig(state.draftSyncConfig, store: store)
                    } label: {
                        Label(syncService.isSyncing ? "同步中..." : "立即同步", systemImage: "arrow.triangle.2.circlepath")
                            .font(.caption)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(syncService.isSyncing)

                    if let status = syncService.syncStatus {
                        Text(status)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
            } else {
                Text("当前仅保存在本机 Application Support 目录。")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
    }
}
