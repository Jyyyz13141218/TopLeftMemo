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

struct MemoItem: Identifiable, Codable, Equatable {
    var id: UUID
    var title: String
    var notes: String
    var priority: MemoPriority
    var dueAt: Date?
    /// Default 3-stage DDL reminder milestones in hours before dueAt: 24h, 12h, 3h.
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
        reminderHours: [Int] = MemoItem.defaultReminderHours,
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
        self.reminderHours = reminderHours.sorted(by: >)
        self.triggeredStages = triggeredStages
        self.snoozedUntil = snoozedUntil
        self.isCompleted = isCompleted
        self.completedAt = completedAt
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.source = source
    }

    /// Returns the most urgent unacknowledged reminder stage (in hours before dueAt) that is currently due.
    func activeReminderStage(at now: Date = Date()) -> Int? {
        guard !isCompleted, let dueAt else { return nil }
        if let snoozedUntil, now < snoozedUntil {
            return nil
        }

        let sortedDesc = reminderHours.sorted(by: >) // e.g. [24, 12, 3]
        var dueStages: [Int] = []
        for stage in sortedDesc {
            let triggerTime = dueAt.addingTimeInterval(-TimeInterval(stage) * 3600)
            if now >= triggerTime && !triggeredStages.contains(stage) {
                dueStages.append(stage)
            }
        }
        // Pick the smallest hour value (closest to DDL, e.g., 3h over 12h over 24h).
        return dueStages.min()
    }

    func stageIndexDescription(for stage: Int) -> String {
        let sortedDesc = reminderHours.sorted(by: >)
        if let idx = sortedDesc.firstIndex(of: stage) {
            return "第 \(idx + 1)/\(sortedDesc.count) 次提醒（提前 \(stage)h）"
        }
        return "提前 \(stage)h 提醒"
    }
}

struct MemoDatabase: Codable {
    var version: Int = 1
    var memos: [MemoItem] = []
}
