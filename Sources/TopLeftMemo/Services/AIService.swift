import Foundation

enum AIServiceError: LocalizedError {
    case missingAPIKey
    case invalidURL
    case httpError(Int, String)
    case invalidResponse

    var errorDescription: String? {
        switch self {
        case .missingAPIKey:
            return "请先在 AI 设置中填写 API Key（或使用 Antigravity / Codex MCP 联动）"
        case .invalidURL:
            return "API Base URL 格式无效"
        case .httpError(let code, let body):
            return "AI 请求失败 (\(code)): \(body)"
        case .invalidResponse:
            return "AI 返回格式无法解析"
        }
    }
}

@MainActor
final class AIService: ObservableObject {
    @Published var config: AIConfig
    @Published var isBusy = false
    @Published var lastStatusMessage: String?

    init(config: AIConfig = AIConfig.load()) {
        self.config = config
    }

    func saveConfig(_ newConfig: AIConfig) {
        self.config = newConfig
        newConfig.save()
    }

    /// Uses the configured OpenAI-compatible AI (DeepSeek, OpenAI/Codex, Gemini, etc.)
    /// to prioritize pending memos and enrich actionable notes / deadlines.
    func organizeMemos(in store: MemoStore) async {
        let pending = store.pendingMemos
        guard !pending.isEmpty else {
            lastStatusMessage = "暂无待办需要整理"
            return
        }

        isBusy = true
        lastStatusMessage = "正在调用 \(config.provider.displayName) 整理..."
        defer { isBusy = false }

        do {
            let isoFormatter = ISO8601DateFormatter()
            let nowStr = isoFormatter.string(from: Date())
            let itemsPayload: [[String: Any]] = pending.map { memo in
                [
                    "id": memo.id.uuidString,
                    "title": memo.title,
                    "notes": memo.notes,
                    "priority": memo.priority.rawValue,
                    "dueAt": memo.dueAt.map { isoFormatter.string(from: $0) } ?? "",
                    "deadlineMode": memo.deadlineMode.rawValue
                ]
            }

            let inputJSON = String(data: try JSONSerialization.data(withJSONObject: itemsPayload), encoding: .utf8) ?? "[]"
            let systemPrompt = """
            你是用户的个人效率助手。当前时间是 \(nowStr)。
            请根据用户待办事项的紧急程度、重要性和截止时间，重新评估 priority（high/medium/low）和 deadlineMode（before=在此之前完成，exact=准点必须完成），并在 notes 中给出简短的一句话行动建议（不超过30字）。
            如果某条任务没有明确具体时间或未区分“在此之前完成/准点”，请不要擅自编造 dueAt，可在 notes 中提醒用户补充具体时间与类型。
            严格返回 JSON 数组，不要包含 markdown 代码块或多余解释，格式：
            [{"id":"...","priority":"high|medium|low","deadlineMode":"before|exact","notes":"...","dueAt":"ISO8601或空字符串"}]
            """

            let reply = try await chatCompletion(system: systemPrompt, user: inputJSON)
            let cleaned = extractJSONArray(from: reply)
            guard let data = cleaned.data(using: .utf8),
                  let updates = try JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
                throw AIServiceError.invalidResponse
            }

            var updatedMemos = store.memos
            for upd in updates {
                guard let idStr = upd["id"] as? String,
                      let uuid = UUID(uuidString: idStr),
                      let idx = updatedMemos.firstIndex(where: { $0.id == uuid }) else { continue }

                if let pStr = upd["priority"] as? String, let pri = MemoPriority(rawValue: pStr) {
                    updatedMemos[idx].priority = pri
                }
                if let mStr = upd["deadlineMode"] as? String, let mode = DeadlineMode(rawValue: mStr) {
                    updatedMemos[idx].deadlineMode = mode
                }
                if let notes = upd["notes"] as? String, !notes.isEmpty {
                    updatedMemos[idx].notes = notes
                }
                if let dueStr = upd["dueAt"] as? String, !dueStr.isEmpty,
                   let parsedDue = isoFormatter.date(from: dueStr) {
                    updatedMemos[idx].dueAt = parsedDue
                }
                updatedMemos[idx].updatedAt = Date()
                updatedMemos[idx].source = .ai
            }

            store.replaceAllMemos(updatedMemos)
            lastStatusMessage = "已完成 AI 优先级与行动建议整理"
        } catch {
            lastStatusMessage = error.localizedDescription
        }
    }

    private func chatCompletion(system: String, user: String) async throws -> String {
        let trimmedBase = config.baseURL.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if config.provider != .custom && config.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw AIServiceError.missingAPIKey
        }

        guard let url = URL(string: "\(trimmedBase)/chat/completions") else {
            throw AIServiceError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if !config.apiKey.isEmpty {
            request.setValue("Bearer \(config.apiKey)", forHTTPHeaderField: "Authorization")
        }

        let body: [String: Any] = [
            "model": config.model,
            "temperature": 0.2,
            "messages": [
                ["role": "system", "content": system],
                ["role": "user", "content": user]
            ]
        ]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let httpResp = response as? HTTPURLResponse else {
            throw AIServiceError.invalidResponse
        }
        guard (200..<300).contains(httpResp.statusCode) else {
            let errText = String(data: data, encoding: .utf8) ?? ""
            throw AIServiceError.httpError(httpResp.statusCode, errText)
        }

        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = json["choices"] as? [[String: Any]],
              let message = choices.first?["message"] as? [String: Any],
              let content = message["content"] as? String else {
            throw AIServiceError.invalidResponse
        }
        return content
    }

    private func extractJSONArray(from text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let start = trimmed.firstIndex(of: "["), let end = trimmed.lastIndex(of: "]"), start <= end {
            return String(trimmed[start...end])
        }
        return trimmed
    }
}
