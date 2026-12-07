import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../src/server.js';

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(addr.port);
    });
  });
}

function closeServer(server, wss) {
  return new Promise((resolve) => {
    for (const client of wss.clients) {
      client.terminate();
    }
    wss.close(() => {
      server.closeAllConnections?.();
      server.close(resolve);
    });
  });
}

test('Auth, multi-device LWW sync, and WebSocket push', async () => {
  const { server, wss, db } = createApp({ dbPath: ':memory:' });
  const port = await listen(server);
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Register user
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', email: 'alice@example.com', password: 'password123' }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.ok(regData.token);
    assert.equal(regData.user.username, 'alice');

    // 2. Duplicate register fails with 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    });
    assert.equal(dupRes.status, 409);

    // 3. Login from Windows device
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account: 'alice',
        password: 'password123',
        deviceId: 'win-dev-1',
        deviceName: 'Windows-PC',
        platform: 'win32',
      }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();

    // 4. Connect macOS device over WebSocket
    const wsMac = new WebSocket(
      `ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}&deviceId=mac-dev-1&deviceName=MacBook-Pro&platform=darwin`
    );

    const wsMessages = [];
    wsMac.on('message', (data) => {
      wsMessages.push(JSON.parse(String(data)));
    });
    await new Promise((resolve, reject) => {
      wsMac.on('open', resolve);
      wsMac.on('error', reject);
    });

    // Wait briefly for initial 'connected' message
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(wsMessages.some((m) => m.type === 'connected'));

    // 5. Windows device syncs a new memo; macOS device should receive memos_updated via WS
    const memoId = '11111111-1111-4111-8111-111111111111';
    const t1 = '2026-12-06T10:00:00.000Z';
    const syncRes = await fetch(`${baseUrl}/api/memos/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        deviceId: 'win-dev-1',
        memos: [
          {
            id: memoId,
            title: '提交跨平台版本',
            notes: '完成双端联调',
            priority: 'high',
            dueAt: '2026-12-07T18:00:00.000Z',
            reminderHours: [24, 12, 3],
            triggeredStages: [],
            isCompleted: false,
            createdAt: t1,
            updatedAt: t1,
            source: 'user',
          },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncData = await syncRes.json();
    assert.equal(syncData.changedCount, 1);
    assert.equal(syncData.memos.length, 1);

    await new Promise((r) => setTimeout(r, 80));
    const pushMsg = wsMessages.find((m) => m.type === 'memos_updated');
    assert.ok(pushMsg, 'macOS device should receive memos_updated WebSocket push');
    assert.equal(pushMsg.memos[0].title, '提交跨平台版本');

    // 6. Older timestamp from stale client should NOT overwrite newer memo
    const staleSync = await fetch(`${baseUrl}/api/memos/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        deviceId: 'mac-dev-1',
        memos: [
          {
            id: memoId,
            title: 'Stale Title',
            updatedAt: '2026-12-06T09:00:00.000Z',
          },
        ],
      }),
    });
    const staleData = await staleSync.json();
    assert.equal(staleData.changedCount, 0);
    assert.equal(staleData.memos[0].title, '提交跨平台版本');

    // 7. Check /api/auth/me lists both devices
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 200);
    const meData = await meRes.json();
    assert.equal(meData.devices.length, 2);

    wsMac.terminate();
  } finally {
    db.close();
    await closeServer(server, wss);
  }
});
