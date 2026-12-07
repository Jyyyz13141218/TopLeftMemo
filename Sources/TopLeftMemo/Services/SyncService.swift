import Combine
import Foundation

@MainActor
final class SyncService: ObservableObject {
    @Published var config: SyncConfig
    @Published var isSyncing = false
    @Published var syncStatus: String?

    private var timer: Timer?

    init(config: SyncConfig = SyncConfig.load()) {
        self.config = config
        if config.mode == .githubGist && !config.githubToken.isEmpty {
            startPeriodicSync(store: nil)
        }
    }

    isolated deinit {
        timer?.invalidate()
    }

    func bind(store: MemoStore) {
        timer?.invalidate()
        guard config.mode == .githubGist && !config.githubToken.isEmpty else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self, weak store] _ in
            guard let self, let store else { return }
            Task { @MainActor in
                await self.syncWithGist(store: store)
            }
        }
    }

    private func startPeriodicSync(store: MemoStore?) {
        if let store { bind(store: store) }
    }

    func saveConfig(_ newConfig: SyncConfig, store: MemoStore) {
        self.config = newConfig
        newConfig.save()
        store.switchStorage(to: newConfig.mode)
        bind(store: store)
        if newConfig.mode == .githubGist && !newConfig.githubToken.isEmpty {
            Task { await syncWithGist(store: store) }
        } else if newConfig.mode == .iCloudDrive {
            if MemoStore.iCloudDirectory() == nil {
                syncStatus = "未检测到 iCloud Drive，请先在系统设置登录 iCloud"
            } else {
                syncStatus = "已切换至 iCloud Drive 自动同步"
            }
        } else {
            syncStatus = "已切换为仅本机存储"
        }
    }

    func syncWithGist(store: MemoStore) async {
        guard config.mode == .githubGist else { return }
        let token = config.githubToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else {
            syncStatus = "请填写 GitHub Token"
            return
        }

        isSyncing = true
        syncStatus = "正在同步 GitHub Gist..."
        defer { isSyncing = false }

        do {
            if config.gistID.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                let createdID = try await createGist(token: token, store: store)
                config.gistID = createdID
                config.lastSyncedAt = Date()
                config.save()
                syncStatus = "已创建私有 Gist 并同步"
                return
            }

            let remoteMemos = try await fetchGistMemos(token: token, gistID: config.gistID)
            store.mergeRemoteMemos(remoteMemos)
            try await updateGist(token: token, gistID: config.gistID, store: store)
            config.lastSyncedAt = Date()
            config.save()
            syncStatus = "Gist 同步成功 (\(Date().formatted(date: .omitted, time: .shortened)))"
        } catch {
            syncStatus = "同步失败: \(error.localizedDescription)"
        }
    }

    private func fetchGistMemos(token: String, gistID: String) async throws -> [MemoItem] {
        guard let url = URL(string: "https://api.github.com/gists/\(gistID)") else {
            throw URLError(.badURL)
        }
        var req = URLRequest(url: url)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")

        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw NSError(domain: "GistSync", code: 1, userInfo: [NSLocalizedDescriptionKey: "读取 Gist 失败"])
        }

        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let files = json["files"] as? [String: Any],
              let memoFile = files["memos.json"] as? [String: Any],
              let content = memoFile["content"] as? String,
              let contentData = content.data(using: .utf8) else {
            return []
        }

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return (try? decoder.decode(MemoDatabase.self, from: contentData))?.memos ?? []
    }

    private func createGist(token: String, store: MemoStore) async throws -> String {
        guard let url = URL(string: "https://api.github.com/gists") else {
            throw URLError(.badURL)
        }
        let content = String(data: store.encodedDatabaseData() ?? Data("{\"version\":1,\"memos\":[]}".utf8), encoding: .utf8) ?? "{}"
        let payload: [String: Any] = [
            "description": "TopLeftMemo Cloud Sync",
            "public": false,
            "files": [
                "memos.json": ["content": content]
            ]
        ]

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = json["id"] as? String else {
            throw NSError(domain: "GistSync", code: 2, userInfo: [NSLocalizedDescriptionKey: "创建私有 Gist 失败"])
        }
        return id
    }

    private func updateGist(token: String, gistID: String, store: MemoStore) async throws {
        guard let url = URL(string: "https://api.github.com/gists/\(gistID)") else {
            throw URLError(.badURL)
        }
        let content = String(data: store.encodedDatabaseData() ?? Data(), encoding: .utf8) ?? "{}"
        let payload: [String: Any] = [
            "files": [
                "memos.json": ["content": content]
            ]
        ]

        var req = URLRequest(url: url)
        req.httpMethod = "PATCH"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (_, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw NSError(domain: "GistSync", code: 3, userInfo: [NSLocalizedDescriptionKey: "上传 Gist 失败"])
        }
    }
}
