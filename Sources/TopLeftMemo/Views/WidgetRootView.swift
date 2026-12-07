import SwiftUI

enum QuickDDLOption: String, CaseIterable, Identifiable {
    case none = "无DDL"
    case in4h = "+4h"
    case in13h = "+13h"
    case in25h = "+25h"
    case in48h = "+48h"
    case custom = "指定日期时间"

    var id: String { rawValue }

    func targetDate(customDate: Date) -> Date? {
        let now = Date()
        switch self {
        case .none: return nil
        case .in4h: return now.addingTimeInterval(4 * 3600)
        case .in13h: return now.addingTimeInterval(13 * 3600)
        case .in25h: return now.addingTimeInterval(25 * 3600)
        case .in48h: return now.addingTimeInterval(48 * 3600)
        case .custom: return customDate
        }
    }
}

@MainActor
final class WidgetUIState: ObservableObject {
    @Published var newTitle = ""
    @Published var newPriority: MemoPriority = .medium
    @Published var ddlOption: QuickDDLOption = .none
    @Published var deadlineMode: DeadlineMode = .before
    @Published var customDueDate = Date().addingTimeInterval(2 * 3600)
    @Published var showCompleted = false
}

struct WidgetRootView: View {
    @ObservedObject var store: MemoStore
    @ObservedObject var reminderEngine: ReminderEngine
    @ObservedObject var aiService: AIService
    @ObservedObject var syncService: SyncService
    @ObservedObject var panelController: FloatingPanelController
    @ObservedObject var uiState: WidgetUIState
    @ObservedObject var settingsState: AISettingsState

    @FocusState private var isInputFocused: Bool

    var body: some View {
        Group {
            if panelController.isExpanded {
                expandedCard
            } else {
                capsuleView
            }
        }
        .onHover { hovering in
            panelController.setHovering(hovering)
        }
        .onChange(of: isInputFocused) { _, focused in
            panelController.isEditing = focused
            if focused {
                panelController.activateForTyping()
            } else {
                panelController.collapseIfAllowed()
            }
        }
        .onChange(of: reminderEngine.activeReminder) { _, reminder in
            panelController.setHasActiveReminder(reminder != nil)
        }
    }

    // MARK: - Capsule Mode

    private var capsuleView: some View {
        HStack(spacing: 8) {
            Circle()
                .fill(reminderEngine.activeReminder != nil ? Color.red : (store.pendingMemos.isEmpty ? Color.green : Color.blue))
                .frame(width: 8, height: 8)

            Text("备忘 \(store.pendingMemos.count)")
                .font(.system(size: 12, weight: .semibold))

            if let next = store.nextDueMemo, let due = next.dueAt {
                Divider()
                    .frame(height: 12)
                Text(shortCountdown(to: due))
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            } else {
                Text("悬停展开")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
            }

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .frame(width: FloatingPanelController.capsuleSize.width, height: FloatingPanelController.capsuleSize.height)
        .background(.ultraThinMaterial, in: Capsule())
        .overlay(
            Capsule()
                .stroke(Color.primary.opacity(0.14), lineWidth: 1)
        )
    }

    // MARK: - Expanded Card Mode

    private var expandedCard: some View {
        ZStack {
            VStack(spacing: 0) {
                headerBar
                Divider()

                if panelController.showSettings {
                    AISettingsView(
                        aiService: aiService,
                        syncService: syncService,
                        store: store,
                        state: settingsState
                    ) {
                        panelController.showSettings = false
                        panelController.collapseIfAllowed()
                    }
                } else {
                    quickAddSection
                    Divider()
                    memoListSection
                    if let status = aiService.lastStatusMessage ?? syncService.syncStatus {
                        Divider()
                        HStack {
                            Text(status)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                            Spacer()
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                    }
                }
            }
            .frame(width: FloatingPanelController.expandedSize.width, height: FloatingPanelController.expandedSize.height)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
            .overlay(
                RoundedRectangle(cornerRadius: 14)
                    .stroke(Color.primary.opacity(0.15), lineWidth: 1)
            )

            if let reminder = reminderEngine.activeReminder {
                Color.black.opacity(0.28)
                    .clipShape(RoundedRectangle(cornerRadius: 14))

                ReminderOverlayView(
                    reminder: reminder,
                    onCompleteNow: { reminderEngine.completeNow() },
                    onSnooze: { minutes in reminderEngine.snooze(minutes: minutes) },
                    onAcknowledgeStage: { reminderEngine.acknowledgeCurrentStage() }
                )
                .padding(14)
            }
        }
    }

    private var headerBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "checklist")
                .foregroundStyle(.blue)
            Text("TopLeftMemo")
                .font(.system(size: 13, weight: .semibold))
            Text("\(store.pendingMemos.count) 待办")
                .font(.caption2)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Color.blue.opacity(0.14), in: Capsule())

            Spacer()

            if syncService.config.mode == .githubGist {
                Button {
                    Task { await syncService.syncWithGist(store: store) }
                } label: {
                    Image(systemName: "arrow.triangle.2.circlepath")
                        .font(.caption)
                        .foregroundStyle(syncService.isSyncing ? .blue : .secondary)
                }
                .buttonStyle(.plain)
                .disabled(syncService.isSyncing)
                .help("立即与 GitHub Gist 同步")
            }

            Button {
                Task { await aiService.organizeMemos(in: store) }
            } label: {
                if aiService.isBusy {
                    ProgressView()
                        .controlSize(.small)
                } else {
                    Label("AI整理", systemImage: "sparkles")
                        .font(.caption)
                }
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .disabled(aiService.isBusy)

            Button {
                panelController.togglePin()
            } label: {
                Image(systemName: panelController.isPinned ? "pin.fill" : "pin")
                    .font(.caption)
                    .foregroundStyle(panelController.isPinned ? .orange : .secondary)
            }
            .buttonStyle(.plain)
            .help(panelController.isPinned ? "取消锁定展开" : "锁定保持展开")

            Button {
                settingsState.draftAIConfig = aiService.config
                settingsState.draftSyncConfig = syncService.config
                panelController.showSettings.toggle()
            } label: {
                Image(systemName: "gearshape")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .buttonStyle(.plain)
            .help("AI 与多端同步设置")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
    }

    private var quickAddSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                TextField("记一条备忘，回车保存...", text: $uiState.newTitle)
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 12))
                    .focused($isInputFocused)
                    .onTapGesture {
                        panelController.activateForTyping()
                    }
                    .onSubmit {
                        submitNewMemo()
                    }

                Button(action: submitNewMemo) {
                    Image(systemName: "plus.circle.fill")
                        .font(.title3)
                        .foregroundStyle(.blue)
                }
                .buttonStyle(.plain)
            }

            HStack(spacing: 6) {
                Picker("", selection: $uiState.newPriority) {
                    ForEach(MemoPriority.allCases) { p in
                        Text(p.label).tag(p)
                    }
                }
                .labelsHidden()
                .pickerStyle(.segmented)
                .frame(width: 96)

                Picker("DDL", selection: $uiState.ddlOption) {
                    ForEach(QuickDDLOption.allCases) { opt in
                        Text(opt.rawValue).tag(opt)
                    }
                }
                .labelsHidden()
                .controlSize(.small)
                .frame(maxWidth: .infinity)
            }

            if uiState.ddlOption != .none {
                Picker("时间类型", selection: $uiState.deadlineMode) {
                    ForEach(DeadlineMode.allCases) { mode in
                        Text(mode.label).tag(mode)
                    }
                }
                .labelsHidden()
                .pickerStyle(.segmented)
                .controlSize(.small)
            }

            if uiState.ddlOption == .custom {
                DatePicker(
                    "具体时间",
                    selection: $uiState.customDueDate,
                    in: Date()...,
                    displayedComponents: [.date, .hourAndMinute]
                )
                .font(.caption2)
                .controlSize(.small)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    private var memoListSection: some View {
        ScrollView {
            LazyVStack(spacing: 6) {
                if store.pendingMemos.isEmpty {
                    Text("暂无待办，在上方输入或让 Antigravity / Codex 帮你添加")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.vertical, 28)
                        .padding(.horizontal, 16)
                } else {
                    ForEach(store.pendingMemos) { memo in
                        memoRow(memo)
                    }
                }

                if !store.completedMemos.isEmpty {
                    DisclosureGroup("已完成 (\(store.completedMemos.count))", isExpanded: $uiState.showCompleted) {
                        VStack(spacing: 4) {
                            ForEach(store.completedMemos) { memo in
                                memoRow(memo)
                            }
                            Button("清空已完成") {
                                store.clearCompleted()
                            }
                            .font(.caption2)
                            .foregroundStyle(.red)
                            .buttonStyle(.plain)
                            .padding(.top, 4)
                        }
                        .padding(.top, 4)
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(.top, 6)
                }
            }
            .padding(10)
        }
    }

    private func memoRow(_ memo: MemoItem) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Button {
                store.toggleCompleted(id: memo.id)
            } label: {
                Image(systemName: memo.isCompleted ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(memo.isCompleted ? .green : priorityColor(memo.priority))
                    .font(.system(size: 14))
            }
            .buttonStyle(.plain)
            .padding(.top, 2)

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 4) {
                    Text(memo.title)
                        .font(.system(size: 12, weight: .medium))
                        .strikethrough(memo.isCompleted)
                        .foregroundStyle(memo.isCompleted ? .secondary : .primary)

                    if memo.source == .ai {
                        Text("AI")
                            .font(.system(size: 9, weight: .bold))
                            .padding(.horizontal, 4)
                            .padding(.vertical, 1)
                            .background(Color.purple.opacity(0.18), in: Capsule())
                            .foregroundStyle(.purple)
                    }
                }

                if !memo.notes.isEmpty {
                    Text(memo.notes)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }

                if let dueAt = memo.dueAt, !memo.isCompleted {
                    HStack(spacing: 4) {
                        Image(systemName: memo.deadlineMode == .exact ? "alarm" : "bell")
                        Text("\(memo.deadlineMode.shortBadge): \(dueAt.formatted(date: .numeric, time: .shortened)) (\(shortCountdown(to: dueAt)))")
                    }
                    .font(.system(size: 10))
                    .foregroundStyle(dueAt.timeIntervalSinceNow <= 3 * 3600 ? .red : .orange)
                }
            }

            Spacer(minLength: 4)

            Button {
                store.deleteMemo(id: memo.id)
            } label: {
                Image(systemName: "trash")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            .buttonStyle(.plain)
        }
        .padding(8)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
    }

    private func submitNewMemo() {
        let due = uiState.ddlOption.targetDate(customDate: uiState.customDueDate)
        store.addMemo(
            title: uiState.newTitle,
            priority: uiState.newPriority,
            dueAt: due,
            deadlineMode: uiState.deadlineMode
        )
        uiState.newTitle = ""
        uiState.ddlOption = .none
        isInputFocused = false
        if syncService.config.mode == .githubGist {
            Task { await syncService.syncWithGist(store: store) }
        }
    }

    private func priorityColor(_ p: MemoPriority) -> Color {
        switch p {
        case .high: return .red
        case .medium: return .orange
        case .low: return .blue
        }
    }

    private func shortCountdown(to date: Date) -> String {
        let diff = Int(date.timeIntervalSinceNow)
        if diff <= 0 { return "已到期" }
        let hours = diff / 3600
        let mins = (diff % 3600) / 60
        if hours >= 24 {
            return "剩\(hours / 24)天\(hours % 24)h"
        } else if hours > 0 {
            return "剩\(hours)h\(mins)m"
        } else {
            return "剩\(mins)m"
        }
    }
}
