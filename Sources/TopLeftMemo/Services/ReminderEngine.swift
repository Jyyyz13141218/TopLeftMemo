import AppKit
import Combine
import Foundation

struct ActiveReminder: Identifiable, Equatable {
    let memo: MemoItem
    let stageHours: Int

    var id: String {
        "\(memo.id.uuidString)-\(stageHours)"
    }
}

@MainActor
final class ReminderEngine: ObservableObject {
    @Published private(set) var activeReminder: ActiveReminder?

    private let store: MemoStore
    private var timer: Timer?
    private var cancellables = Set<AnyCancellable>()
    private var lastSoundReminderID: String?

    var onReminderTriggered: ((ActiveReminder) -> Void)?

    init(store: MemoStore) {
        self.store = store

        store.$memos
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                self?.evaluateReminders()
            }
            .store(in: &cancellables)

        timer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.evaluateReminders()
            }
        }
        evaluateReminders()
    }

    isolated deinit {
        timer?.invalidate()
    }

    func evaluateReminders(now: Date = Date()) {
        let candidates: [ActiveReminder] = store.pendingMemos.compactMap { memo in
            guard let stage = memo.activeReminderStage(at: now) else { return nil }
            return ActiveReminder(memo: memo, stageHours: stage)
        }

        // Most urgent first: smallest stageHours, then earliest dueAt
        let sorted = candidates.sorted { lhs, rhs in
            if lhs.stageHours != rhs.stageHours {
                return lhs.stageHours < rhs.stageHours
            }
            return (lhs.memo.dueAt ?? .distantFuture) < (rhs.memo.dueAt ?? .distantFuture)
        }

        let next = sorted.first
        if next != activeReminder {
            activeReminder = next
            if let next {
                if lastSoundReminderID != next.id {
                    lastSoundReminderID = next.id
                    if NSSound(named: "Glass")?.play() != true {
                        NSSound.beep()
                    }
                }
                onReminderTriggered?(next)
            }
        }
    }

    func completeNow() {
        guard let current = activeReminder else { return }
        store.completeMemo(id: current.memo.id)
        lastSoundReminderID = nil
        evaluateReminders()
    }

    func snooze(minutes: Int) {
        guard let current = activeReminder else { return }
        store.snoozeMemo(id: current.memo.id, minutes: minutes)
        lastSoundReminderID = nil
        evaluateReminders()
    }

    func acknowledgeCurrentStage() {
        guard let current = activeReminder else { return }
        store.acknowledgeStage(id: current.memo.id, stage: current.stageHours)
        lastSoundReminderID = nil
        evaluateReminders()
    }
}
