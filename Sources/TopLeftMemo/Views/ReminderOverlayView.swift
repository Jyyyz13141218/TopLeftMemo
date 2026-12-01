import SwiftUI

struct ReminderOverlayView: View {
    let reminder: ActiveReminder
    let onCompleteNow: () -> Void
    let onSnooze: (Int) -> Void
    let onAcknowledgeStage: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: "bell.badge.fill")
                    .font(.title3)
                    .foregroundStyle(.red)
                VStack(alignment: .leading, spacing: 2) {
                    Text("DDL 强提醒 · 需手动确认")
                        .font(.headline)
                        .foregroundStyle(.primary)
                    Text(reminder.memo.stageIndexDescription(for: reminder.stageHours))
                        .font(.caption)
                        .foregroundStyle(.red)
                }
                Spacer()
            }

            Divider()

            VStack(alignment: .leading, spacing: 6) {
                Text(reminder.memo.title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.primary)
                    .fixedSize(horizontal: false, vertical: true)

                if !reminder.memo.notes.isEmpty {
                    Text(reminder.memo.notes)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if let dueAt = reminder.memo.dueAt {
                    HStack(spacing: 4) {
                        Image(systemName: "clock")
                        Text("截止时间：\(dueAt.formatted(date: .abbreviated, time: .shortened))")
                    }
                    .font(.caption)
                    .foregroundStyle(.orange)
                    .padding(.top, 2)
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.red.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))

            VStack(spacing: 8) {
                Button(action: onCompleteNow) {
                    Label("现在完成", systemImage: "checkmark.circle.fill")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)

                HStack(spacing: 6) {
                    snoozeButton(title: "15分钟后再提醒", minutes: 15)
                    snoozeButton(title: "1小时后", minutes: 60)
                    snoozeButton(title: "3小时后", minutes: 180)
                }

                Button(action: onAcknowledgeStage) {
                    Text("已知晓本轮，等待下一节点提醒")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.plain)
                .padding(.top, 2)
            }
        }
        .padding(14)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(Color.red.opacity(0.45), lineWidth: 1.5)
        )
    }

    private func snoozeButton(title: String, minutes: Int) -> some View {
        Button {
            onSnooze(minutes)
        } label: {
            Text(title)
                .font(.caption)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 5)
        }
        .buttonStyle(.bordered)
    }
}
