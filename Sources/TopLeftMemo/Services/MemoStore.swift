import Combine
import Foundation

@MainActor
final class MemoStore: ObservableObject {
    @Published private(set) var memos: [MemoItem] = []

    private(set) var fileURL: URL
    private var directoryWatcher: DispatchSourceFileSystemObject?
    private var directoryFD: Int32 = -1
    private var lastLoadedModificationDate: Date?
    private var isWritingLocally = false

    nonisolated static func appSupportDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        return base.appendingPathComponent("TopLeftMemo", isDirectory: true)
    }

    nonisolated static func iCloudDirectory() -> URL? {
        let iCloudRoot = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs", isDirectory: true)
        guard FileManager.default.fileExists(atPath: iCloudRoot.path) else {
            return nil
        }
        return iCloudRoot.appendingPathComponent("TopLeftMemo", isDirectory: true)
    }

    nonisolated static func defaultMemosURL(for syncMode: SyncMode) -> URL {
        if syncMode == .iCloudDrive, let icloudDir = iCloudDirectory() {
            return icloudDir.appendingPathComponent("memos.json")
        }
        return appSupportDirectory().appendingPathComponent("memos.json")
    }

    init(fileURL: URL? = nil, syncMode: SyncMode = SyncConfig.load().mode) {
        let resolvedURL = fileURL ?? Self.defaultMemosURL(for: syncMode)
        try? FileManager.default.createDirectory(at: resolvedURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        self.fileURL = resolvedURL

        if !FileManager.default.fileExists(atPath: self.fileURL.path) {
            persist(memos: [])
        }

        loadFromDisk()
        startWatchingDirectory()
    }

    isolated deinit {
        directoryWatcher?.cancel()
    }

    func switchStorage(to syncMode: SyncMode) {
        let newURL = Self.defaultMemosURL(for: syncMode)
        guard newURL != fileURL else { return }

        let currentMemos = memos
        directoryWatcher?.cancel()
        directoryWatcher = nil
        directoryFD = -1

        try? FileManager.default.createDirectory(at: newURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        self.fileURL = newURL

        if FileManager.default.fileExists(atPath: newURL.path) {
            let existing = Self.readMemos(from: newURL)
            let merged = Self.mergeMemos(local: currentMemos, remote: existing)
            applyAndPersist(merged)
        } else {
            applyAndPersist(currentMemos)
        }
        startWatchingDirectory()
    }

    // MARK: - Queries

    var pendingMemos: [MemoItem] {
        memos
            .filter { !$0.isCompleted }
            .sorted { lhs, rhs in
                if lhs.priority.sortOrder != rhs.priority.sortOrder {
                    return lhs.priority.sortOrder < rhs.priority.sortOrder
                }
                switch (lhs.dueAt, rhs.dueAt) {
                case let (l?, r?): return l < r
                case (_?, nil): return true
                case (nil, _?): return false
                case (nil, nil): return lhs.createdAt > rhs.createdAt
                }
            }
    }

    var completedMemos: [MemoItem] {
        memos
            .filter { $0.isCompleted }
            .sorted { ($0.completedAt ?? $0.updatedAt) > ($1.completedAt ?? $1.updatedAt) }
    }

    var nextDueMemo: MemoItem? {
        pendingMemos
            .filter { $0.dueAt != nil }
            .sorted { ($0.dueAt ?? .distantFuture) < ($1.dueAt ?? .distantFuture) }
            .first
    }

    // MARK: - Mutations

    func addMemo(
        title: String,
        notes: String = "",
        priority: MemoPriority = .medium,
        dueAt: Date? = nil,
        deadlineMode: DeadlineMode = .before,
        reminderHours: [Int]? = nil,
        source: MemoSource = .user
    ) {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        let item = MemoItem(
            title: trimmed,
            notes: notes,
            priority: priority,
            dueAt: dueAt,
            deadlineMode: deadlineMode,
            reminderHours: reminderHours,
            source: source
        )
        var updated = memos
        updated.insert(item, at: 0)
        applyAndPersist(updated)
    }

    func toggleCompleted(id: UUID) {
        var updated = memos
        guard let idx = updated.firstIndex(where: { $0.id == id }) else { return }
        updated[idx].isCompleted.toggle()
        updated[idx].completedAt = updated[idx].isCompleted ? Date() : nil
        updated[idx].snoozedUntil = nil
        updated[idx].updatedAt = Date()
        applyAndPersist(updated)
    }

    func completeMemo(id: UUID) {
        var updated = memos
        guard let idx = updated.firstIndex(where: { $0.id == id }) else { return }
        updated[idx].isCompleted = true
        updated[idx].completedAt = Date()
        updated[idx].snoozedUntil = nil
        updated[idx].updatedAt = Date()
        applyAndPersist(updated)
    }

    func snoozeMemo(id: UUID, minutes: Int) {
        var updated = memos
        guard let idx = updated.firstIndex(where: { $0.id == id }) else { return }
        updated[idx].snoozedUntil = Date().addingTimeInterval(TimeInterval(minutes) * 60)
        updated[idx].updatedAt = Date()
        applyAndPersist(updated)
    }

    func acknowledgeStage(id: UUID, stage: Int) {
        var updated = memos
        guard let idx = updated.firstIndex(where: { $0.id == id }) else { return }
        if !updated[idx].triggeredStages.contains(stage) {
            updated[idx].triggeredStages.append(stage)
        }
        updated[idx].snoozedUntil = nil
        updated[idx].updatedAt = Date()
        applyAndPersist(updated)
    }

    func deleteMemo(id: UUID) {
        var updated = memos
        updated.removeAll { $0.id == id }
        applyAndPersist(updated)
    }

    func clearCompleted() {
        let updated = memos.filter { !$0.isCompleted }
        applyAndPersist(updated)
    }

    func replaceAllMemos(_ newMemos: [MemoItem]) {
        applyAndPersist(newMemos)
    }

    func mergeRemoteMemos(_ remoteMemos: [MemoItem]) {
        let merged = Self.mergeMemos(local: memos, remote: remoteMemos)
        if merged != memos {
            applyAndPersist(merged)
        }
    }

    nonisolated static func mergeMemos(local: [MemoItem], remote: [MemoItem]) -> [MemoItem] {
        var byID: [UUID: MemoItem] = [:]
        for item in local {
            byID[item.id] = item
        }
        for r in remote {
            if let existing = byID[r.id] {
                if r.updatedAt > existing.updatedAt {
                    byID[r.id] = r
                }
            } else {
                byID[r.id] = r
            }
        }
        return Array(byID.values).sorted { $0.createdAt > $1.createdAt }
    }

    // MARK: - Persistence & Real-time Sync

    func loadFromDisk() {
        let decoded = Self.readMemos(from: fileURL)
        if !decoded.isEmpty || FileManager.default.fileExists(atPath: fileURL.path) {
            self.memos = decoded
            self.lastLoadedModificationDate = modificationDate(of: fileURL)
        }
    }

    nonisolated private static func readMemos(from url: URL) -> [MemoItem] {
        guard let data = try? Data(contentsOf: url) else { return [] }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return (try? decoder.decode(MemoDatabase.self, from: data))?.memos ?? []
    }

    func encodedDatabaseData() -> Data? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .iso8601
        return try? encoder.encode(MemoDatabase(version: 1, memos: memos))
    }

    private func applyAndPersist(_ updated: [MemoItem]) {
        self.memos = updated
        persist(memos: updated)
    }

    private func persist(memos: [MemoItem]) {
        isWritingLocally = true
        defer {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
                self?.isWritingLocally = false
            }
        }

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .iso8601

        let db = MemoDatabase(version: 1, memos: memos)
        guard let data = try? encoder.encode(db) else { return }
        try? data.write(to: fileURL, options: .atomic)
        lastLoadedModificationDate = modificationDate(of: fileURL)
    }

    private func startWatchingDirectory() {
        let dirURL = fileURL.deletingLastPathComponent()
        directoryFD = open(dirURL.path, O_EVTONLY)
        guard directoryFD >= 0 else { return }

        let source = DispatchSource.makeFileSystemObjectSource(
            fileDescriptor: directoryFD,
            eventMask: [.write, .rename, .attrib],
            queue: .main
        )
        source.setEventHandler { [weak self] in
            guard let self, !self.isWritingLocally else { return }
            let modDate = self.modificationDate(of: self.fileURL)
            if modDate != self.lastLoadedModificationDate {
                self.loadFromDisk()
            }
        }
        source.setCancelHandler { [fd = directoryFD] in
            if fd >= 0 { close(fd) }
        }
        source.resume()
        self.directoryWatcher = source
    }

    private func modificationDate(of url: URL) -> Date? {
        let attrs = try? FileManager.default.attributesOfItem(atPath: url.path)
        return attrs?[.modificationDate] as? Date
    }
}
