import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoItem,
  findMostUrgentReminder,
  formatShortCountdown,
  getActiveReminderStage,
  mergeLwwMemos,
  sortPendingMemos,
} from '../core/memoLogic.js';

test('getActiveReminderStage triggers 24h -> 12h -> 3h stages and respects snooze & ack', () => {
  const dueMs = Date.parse('2026-12-10T12:00:00.000Z');
  const memo = createMemoItem({
    title: '准备答辩',
    dueAt: new Date(dueMs).toISOString(),
  });

  // 25h before: no reminder
  assert.equal(getActiveReminderStage(memo, dueMs - 25 * 3600 * 1000), null);

  // 23h before: 24h stage triggers
  assert.equal(getActiveReminderStage(memo, dueMs - 23 * 3600 * 1000), 24);

  // 11h before: 12h stage is more urgent than 24h
  assert.equal(getActiveReminderStage(memo, dueMs - 11 * 3600 * 1000), 12);

  // Acknowledge 12h and 24h -> waiting for 3h
  memo.triggeredStages = [24, 12];
  assert.equal(getActiveReminderStage(memo, dueMs - 11 * 3600 * 1000), null);
  assert.equal(getActiveReminderStage(memo, dueMs - 2 * 3600 * 1000), 3);

  // Snooze suppresses reminder until snoozedUntil
  memo.snoozedUntil = new Date(dueMs - 1 * 3600 * 1000).toISOString();
  assert.equal(getActiveReminderStage(memo, dueMs - 2 * 3600 * 1000), null);
  assert.equal(getActiveReminderStage(memo, dueMs - 30 * 60 * 1000), 3);
});

test('mergeLwwMemos resolves conflicts by latest updatedAt including soft deletes', () => {
  const local = [
    { id: '1', title: 'Old', updatedAt: '2026-12-06T10:00:00.000Z', deletedAt: null },
    { id: '2', title: 'Local Newer', updatedAt: '2026-12-06T12:00:00.000Z', deletedAt: null },
  ];
  const remote = [
    { id: '1', title: 'Remote Newer', updatedAt: '2026-12-06T11:00:00.000Z', deletedAt: null },
    { id: '2', title: 'Remote Older', updatedAt: '2026-12-06T09:00:00.000Z', deletedAt: null },
    { id: '3', title: 'Deleted', updatedAt: '2026-12-06T11:30:00.000Z', deletedAt: '2026-12-06T11:30:00.000Z' },
  ];

  const merged = mergeLwwMemos(local, remote);
  const byId = new Map(merged.map((m) => [m.id, m]));
  assert.equal(byId.get('1').title, 'Remote Newer');
  assert.equal(byId.get('2').title, 'Local Newer');
  assert.ok(byId.get('3').deletedAt);
  assert.equal(sortPendingMemos(merged).length, 2);
});

test('findMostUrgentReminder & formatShortCountdown', () => {
  const now = Date.parse('2026-12-06T12:00:00.000Z');
  const m1 = createMemoItem({ title: 'A', dueAt: new Date(now + 10 * 3600 * 1000).toISOString() });
  const m2 = createMemoItem({ title: 'B', dueAt: new Date(now + 2 * 3600 * 1000).toISOString() });
  const urgent = findMostUrgentReminder([m1, m2], now);
  assert.equal(urgent.memo.title, 'B');
  assert.equal(urgent.stageHours, 3);
  assert.equal(formatShortCountdown(m2.dueAt, now), '2h0m');
  assert.equal(formatShortCountdown(new Date(now - 60000).toISOString(), now), '已逾期');
});
