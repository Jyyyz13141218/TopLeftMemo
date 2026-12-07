export const DEFAULT_REMINDER_HOURS = [24, 12, 3];

export const PRIORITY_ORDER = {
  high: 0,
  medium: 1,
  low: 2,
};

export function createMemoItem({
  id,
  title,
  notes = '',
  priority = 'medium',
  dueAt = null,
  reminderHours = DEFAULT_REMINDER_HOURS,
  source = 'user',
  now = new Date().toISOString(),
}) {
  return {
    id: id || crypto.randomUUID(),
    title: String(title || '').trim(),
    notes: String(notes || ''),
    priority: PRIORITY_ORDER[priority] !== undefined ? priority : 'medium',
    dueAt: dueAt || null,
    reminderHours: [...reminderHours].sort((a, b) => b - a),
    triggeredStages: [],
    snoozedUntil: null,
    isCompleted: false,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    source: source === 'ai' ? 'ai' : 'user',
  };
}

export function getActiveReminderStage(memo, nowMs = Date.now()) {
  if (!memo || memo.isCompleted || memo.deletedAt || !memo.dueAt) return null;
  if (memo.snoozedUntil) {
    const snoozeMs = Date.parse(memo.snoozedUntil);
    if (!Number.isNaN(snoozeMs) && nowMs < snoozeMs) {
      return null;
    }
  }
  const dueMs = Date.parse(memo.dueAt);
  if (Number.isNaN(dueMs)) return null;

  const hours = Array.isArray(memo.reminderHours) ? [...memo.reminderHours].sort((a, b) => b - a) : DEFAULT_REMINDER_HOURS;
  const triggered = Array.isArray(memo.triggeredStages) ? memo.triggeredStages : [];
  const dueStages = [];

  for (const stage of hours) {
    const triggerMs = dueMs - stage * 3600 * 1000;
    if (nowMs >= triggerMs && !triggered.includes(stage)) {
      dueStages.push(stage);
    }
  }

  if (dueStages.length === 0) return null;
  return Math.min(...dueStages);
}

export function sortPendingMemos(memos) {
  return memos
    .filter((m) => !m.isCompleted && !m.deletedAt)
    .sort((a, b) => {
      const pa = PRIORITY_ORDER[a.priority] ?? 1;
      const pb = PRIORITY_ORDER[b.priority] ?? 1;
      if (pa !== pb) return pa - pb;
      if (a.dueAt && b.dueAt) return Date.parse(a.dueAt) - Date.parse(b.dueAt);
      if (a.dueAt && !b.dueAt) return -1;
      if (!a.dueAt && b.dueAt) return 1;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
}

export function sortCompletedMemos(memos) {
  return memos
    .filter((m) => m.isCompleted && !m.deletedAt)
    .sort((a, b) => {
      const ta = Date.parse(a.completedAt || a.updatedAt || '');
      const tb = Date.parse(b.completedAt || b.updatedAt || '');
      return tb - ta;
    });
}

export function findMostUrgentReminder(memos, nowMs = Date.now()) {
  const pending = sortPendingMemos(memos);
  const candidates = [];
  for (const memo of pending) {
    const stageHours = getActiveReminderStage(memo, nowMs);
    if (stageHours !== null) {
      candidates.push({ memo, stageHours });
    }
  }
  candidates.sort((a, b) => {
    if (a.stageHours !== b.stageHours) return a.stageHours - b.stageHours;
    return Date.parse(a.memo.dueAt) - Date.parse(b.memo.dueAt);
  });
  return candidates[0] || null;
}

export function mergeLwwMemos(localMemos, remoteMemos) {
  const map = new Map();
  for (const item of localMemos || []) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const remote of remoteMemos || []) {
    if (!remote || !remote.id) continue;
    const local = map.get(remote.id);
    if (!local) {
      map.set(remote.id, remote);
      continue;
    }
    const localTs = Date.parse(local.updatedAt || '') || 0;
    const remoteTs = Date.parse(remote.updatedAt || '') || 0;
    if (remoteTs >= localTs) {
      map.set(remote.id, remote);
    }
  }
  return Array.from(map.values());
}

export function formatShortCountdown(dueIso, nowMs = Date.now()) {
  if (!dueIso) return '';
  const dueMs = Date.parse(dueIso);
  if (Number.isNaN(dueMs)) return '';
  const diffSec = Math.floor((dueMs - nowMs) / 1000);
  if (diffSec <= 0) return '已逾期';
  const totalMin = Math.floor(diffSec / 60);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}d${hours}h`;
  if (hours > 0) return `${hours}h${mins}m`;
  return `${Math.max(1, mins)}m`;
}
