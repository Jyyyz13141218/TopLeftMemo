import Foundation

enum MemoPriority: String, Codable, CaseIterable, Identifiable {
    case high
    case medium
    case low

    var id: String { rawValue }

    var label: String {
        switch self {
        case .high: return "高"
        case .medium: return "中"
        case .low: return "低"
        }
    }

    var sortOrder: Int {
        switch self {
        case .high: return 0
        case .medium: return 1
        case .low: return 2
        }
    }
}

enum MemoSource: String, Codable {
    case user
    case ai
}

enum DeadlineMode: String, Codable, CaseIterable, Identifiable {
    /// Complete before dueAt (default reminders: 24h, 12h, 3h before dueAt)
    case before
    /// Must happen / complete at exact dueAt (default reminders: 1h before and at dueAt 0h)
    case exact

    var id: String { rawValue }

    var label: String {
        switch self {
        case .before: return "在此之前完成"
        case .exact: return "准点必须完成"
        }
    }

    var shortBadge: String {
        switch self {
        case .before: return "截止"
        case .exact: return "准点"
        }
    }

    var defaultReminderHours: [Int] {
        switch self {
        case .before: return [24, 12, 3]
        case .exact: return [1, 0]
        }
    }
}

struct MemoItem: Identifiable, Codable, Equatable {
    var id: UUID
    var title: String
    var notes: String
    var priority: MemoPriority
    var dueAt: Date?
    var deadlineMode: DeadlineMode
    /// Reminder milestones in hours before dueAt (e.g. [24, 12, 3] for `.before`, [1, 0] for `.exact`).
    var reminderHours: [Int]
    /// Stages (hours) already acknowledged by user.
    var triggeredStages: [Int]
    /// Temporary snooze timestamp for the currently active reminder.
    var snoozedUntil: Date?
    var isCompleted: Bool
    var completedAt: Date?
    var createdAt: Date
    var updatedAt: Date
    var source: MemoSource

    static let defaultReminderHours = [24, 12, 3]

    init(
        id: UUID = UUID(),
        title: String,
        notes: String = "",
        priority: MemoPriority = .medium,
        dueAt: Date? = nil,
        deadlineMode: DeadlineMode = .before,
        reminderHours: [Int]? = nil,
        triggeredStages: [Int] = [],
        snoozedUntil: Date? = nil,
        isCompleted: Bool = false,
        completedAt: Date? = nil,
        createdAt: Date = Date(),
        updatedAt: Date = Date(),
        source: MemoSource = .user
    ) {
        self.id = id
        self.title = title
        self.notes = notes
        self.priority = priority
        self.dueAt = dueAt
        self.deadlineMode = deadlineMode
        self.reminderHours = (reminderHours ?? deadlineMode.defaultReminderHours).sorted(by: >)
        self.triggeredStages = triggeredStages
        self.snoozedUntil = snoozedUntil
        self.isCompleted = isCompleted
        self.completedAt = completedAt
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.source = source
    }

    enum CodingKeys: String, CodingKey {
        case id, title, notes, priority, dueAt, deadlineMode
        case reminderHours, triggeredStages, snoozedUntil
        case isCompleted, completedAt, createdAt, updatedAt, source
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(UUID.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        notes = try c.decodeIfPresent(String.self, forKey: .notes) ?? ""
        priority = try c.decodeIfPresent(MemoPriority.self, forKey: .priority) ?? .medium
        dueAt = try c.decodeIfPresent(Date.self, forKey: .dueAt)
        deadlineMode = try c.decodeIfPresent(DeadlineMode.self, forKey: .deadlineMode) ?? .before
        reminderHours = (try c.decodeIfPresent([Int].self, forKey: .reminderHours) ?? deadlineMode.defaultReminderHours).sorted(by: >)
        triggeredStages = try c.decodeIfPresent([Int].self, forKey: .triggeredStages) ?? []
        snoozedUntil = try c.decodeIfPresent(Date.self, forKey: .snoozedUntil)
        isCompleted = try c.decodeIfPresent(Bool.self, forKey: .isCompleted) ?? false
        completedAt = try c.decodeIfPresent(Date.self, forKey: .completedAt)
        createdAt = try c.decodeIfPresent(Date.self, forKey: .createdAt) ?? Date()
        updatedAt = try c.decodeIfPresent(Date.self, forKey: .updatedAt) ?? Date()
        source = try c.decodeIfPresent(MemoSource.self, forKey: .source) ?? .user
    }

    /// Returns the most urgent unacknowledged reminder stage (in hours before dueAt) that is currently due.
    func activeReminderStage(at now: Date = Date()) -> Int? {
        guard !isCompleted, let dueAt else { return nil }
        if let snoozedUntil, now < snoozedUntil {
            return nil
        }

        let sortedDesc = reminderHours.sorted(by: >)
        var dueStages: [Int] = []
        for stage in sortedDesc {
            let triggerTime = dueAt.addingTimeInterval(-TimeInterval(stage) * 3600)
            if now >= triggerTime && !triggeredStages.contains(stage) {
                dueStages.append(stage)
            }
        }
        return dueStages.min()
    }

    func stageIndexDescription(for stage: Int) -> String {
        let sortedDesc = reminderHours.sorted(by: >)
        let stageLabel = stage == 0 ? "准点时间已到" : "提前 \(stage)h"
        if let idx = sortedDesc.firstIndex(of: stage) {
            return "[\(deadlineMode.label)] 第 \(idx + 1)/\(sortedDesc.count) 次提醒（\(stageLabel)）"
        }
        return "[\(deadlineMode.label)] \(stageLabel) 提醒"
    }
}

struct MemoDatabase: Codable {
    var version: Int = 1
    var memos: [MemoItem] = []
}
