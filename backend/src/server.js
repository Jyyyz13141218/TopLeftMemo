import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { createDatabase, rowToMemo } from './db.js';
import { hashPassword, signToken, verifyPassword, verifyToken } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function nowIso() {
  return new Date().toISOString();
}

function parseTimestamp(iso) {
  const ms = Date.parse(iso || '');
  return Number.isNaN(ms) ? 0 : ms;
}

export function createApp({ dbPath } = {}) {
  const resolvedDbPath =
    dbPath || process.env.TOPLEFT_DB_PATH || path.join(__dirname, '..', 'data', 'topleftmemo.sqlite');
  const db = createDatabase(resolvedDbPath);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  // userId -> Map<ws, { deviceId, deviceName, platform }>
  const userSockets = new Map();

  function getOnlineDevices(userId) {
    const sockets = userSockets.get(userId);
    if (!sockets) return [];
    const byId = new Map();
    for (const meta of sockets.values()) {
      byId.set(meta.deviceId, meta);
    }
    return Array.from(byId.values());
  }

  function broadcastToUser(userId, message, excludeDeviceId = null) {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    const payload = JSON.stringify(message);
    for (const [ws, meta] of sockets.entries()) {
      if (excludeDeviceId && meta.deviceId === excludeDeviceId) continue;
      if (ws.readyState === 1) {
        ws.send(payload);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const token = url.searchParams.get('token');
    const payload = verifyToken(token);
    if (!payload?.userId) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const userId = payload.userId;
    const deviceId = url.searchParams.get('deviceId') || crypto.randomUUID();
    const deviceName = url.searchParams.get('deviceName') || 'Unknown Device';
    const platform = url.searchParams.get('platform') || 'unknown';

    db.prepare(
      `INSERT INTO devices (id, user_id, device_name, platform, last_seen_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id, user_id) DO UPDATE SET
         device_name = excluded.device_name,
         platform = excluded.platform,
         last_seen_at = excluded.last_seen_at`
    ).run(deviceId, userId, deviceName, platform, nowIso());

    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Map());
    }
    userSockets.get(userId).set(ws, { deviceId, deviceName, platform });

    // Send initial connected state & online device list
    const onlineDevices = getOnlineDevices(userId);
    ws.send(JSON.stringify({ type: 'connected', deviceId, onlineDevices }));
    broadcastToUser(userId, { type: 'devices_updated', onlineDevices }, deviceId);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: nowIso() }));
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on('close', () => {
      const sockets = userSockets.get(userId);
      if (sockets) {
        sockets.delete(ws);
        if (sockets.size === 0) {
          userSockets.delete(userId);
        }
      }
      broadcastToUser(userId, {
        type: 'devices_updated',
        onlineDevices: getOnlineDevices(userId),
      });
    });
  });

  function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const payload = verifyToken(token);
    if (!payload?.userId) {
      return res.status(401).json({ error: '未登录或登录已过期' });
    }
    const user = db.prepare('SELECT id, username, email, created_at FROM users WHERE id = ?').get(payload.userId);
    if (!user) {
      return res.status(401).json({ error: '账号不存在' });
    }
    req.user = user;
    next();
  }

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'topleft-memo-backend', time: nowIso() });
  });

  // MARK: - Auth Routes

  app.post('/api/auth/register', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const emailRaw = String(req.body?.email || '').trim().toLowerCase();
    const email = emailRaw || null;
    const password = String(req.body?.password || '');

    if (username.length < 2 || username.length > 40) {
      return res.status(400).json({ error: '用户名长度需在 2-40 个字符之间' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: '密码长度至少为 6 位' });
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE username = ? OR (email IS NOT NULL AND email = ?)')
      .get(username, email);
    if (existing) {
      return res.status(409).json({ error: '用户名或邮箱已被注册' });
    }

    const userId = crypto.randomUUID();
    const createdAt = nowIso();
    const passwordHash = hashPassword(password);

    db.prepare(
      'INSERT INTO users (id, username, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, username, email, passwordHash, createdAt);

    const token = signToken({ userId, username });
    res.status(201).json({
      token,
      user: { id: userId, username, email, createdAt },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const account = String(req.body?.account || req.body?.username || req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    const deviceId = String(req.body?.deviceId || '').trim();
    const deviceName = String(req.body?.deviceName || 'Desktop').trim();
    const platform = String(req.body?.platform || 'unknown').trim();

    if (!account || !password) {
      return res.status(400).json({ error: '请输入账号和密码' });
    }

    const user = db
      .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
      .get(account, account.toLowerCase());

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: '账号或密码错误' });
    }

    if (deviceId) {
      db.prepare(
        `INSERT INTO devices (id, user_id, device_name, platform, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id, user_id) DO UPDATE SET
           device_name = excluded.device_name,
           platform = excluded.platform,
           last_seen_at = excluded.last_seen_at`
      ).run(deviceId, user.id, deviceName, platform, nowIso());
    }

    const token = signToken({ userId: user.id, username: user.username });
    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        createdAt: user.created_at,
      },
    });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const devices = db
      .prepare('SELECT id, device_name, platform, last_seen_at FROM devices WHERE user_id = ? ORDER BY last_seen_at DESC')
      .all(req.user.id)
      .map((d) => ({
        deviceId: d.id,
        deviceName: d.device_name,
        platform: d.platform,
        lastSeenAt: d.last_seen_at,
      }));
    res.json({
      user: {
        id: req.user.id,
        username: req.user.username,
        email: req.user.email,
        createdAt: req.user.created_at,
      },
      devices,
      onlineDevices: getOnlineDevices(req.user.id),
    });
  });

  // MARK: - Memo & Sync Routes

  function upsertMemoForUser(userId, item) {
    const id = String(item.id || crypto.randomUUID());
    const existing = db
      .prepare('SELECT * FROM memos WHERE id = ? AND user_id = ?')
      .get(id, userId);

    const incomingUpdatedAt = item.updatedAt || nowIso();
    if (existing && parseTimestamp(incomingUpdatedAt) < parseTimestamp(existing.updated_at)) {
      return { applied: false, memo: rowToMemo(existing) };
    }

    const createdAt = item.createdAt || existing?.created_at || incomingUpdatedAt;
    const reminderHours = Array.isArray(item.reminderHours) ? item.reminderHours : [24, 12, 3];
    const triggeredStages = Array.isArray(item.triggeredStages) ? item.triggeredStages : [];

    db.prepare(
      `INSERT INTO memos (
         id, user_id, title, notes, priority, due_at, reminder_hours, triggered_stages,
         snoozed_until, is_completed, completed_at, created_at, updated_at, deleted_at, source
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id, user_id) DO UPDATE SET
         title = excluded.title,
         notes = excluded.notes,
         priority = excluded.priority,
         due_at = excluded.due_at,
         reminder_hours = excluded.reminder_hours,
         triggered_stages = excluded.triggered_stages,
         snoozed_until = excluded.snoozed_until,
         is_completed = excluded.is_completed,
         completed_at = excluded.completed_at,
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at,
         source = excluded.source`
    ).run(
      id,
      userId,
      String(item.title ?? ''),
      String(item.notes ?? ''),
      ['high', 'medium', 'low'].includes(item.priority) ? item.priority : 'medium',
      item.dueAt || null,
      JSON.stringify(reminderHours),
      JSON.stringify(triggeredStages),
      item.snoozedUntil || null,
      item.isCompleted ? 1 : 0,
      item.completedAt || null,
      createdAt,
      incomingUpdatedAt,
      item.deletedAt || null,
      item.source === 'ai' ? 'ai' : 'user'
    );

    const saved = db.prepare('SELECT * FROM memos WHERE id = ? AND user_id = ?').get(id, userId);
    return { applied: true, memo: rowToMemo(saved) };
  }

  function listUserMemos(userId, includeDeleted = false) {
    const rows = includeDeleted
      ? db.prepare('SELECT * FROM memos WHERE user_id = ?').all(userId)
      : db.prepare('SELECT * FROM memos WHERE user_id = ? AND deleted_at IS NULL').all(userId);
    return rows.map(rowToMemo);
  }

  app.get('/api/memos', requireAuth, (req, res) => {
    const includeDeleted = req.query.includeDeleted === '1' || req.query.includeDeleted === 'true';
    res.json({
      memos: listUserMemos(req.user.id, includeDeleted),
      serverTime: nowIso(),
    });
  });

  app.post('/api/memos/sync', requireAuth, (req, res) => {
    const incoming = Array.isArray(req.body?.memos) ? req.body.memos : [];
    const sourceDeviceId = req.body?.deviceId || null;

    let changedCount = 0;
    for (const item of incoming) {
      if (!item || !item.id) continue;
      const result = upsertMemoForUser(req.user.id, item);
      if (result.applied) {
        changedCount += 1;
      }
    }

    const allMemos = listUserMemos(req.user.id, true);
    if (changedCount > 0) {
      broadcastToUser(
        req.user.id,
        {
          type: 'memos_updated',
          memos: allMemos,
          sourceDeviceId,
          serverTime: nowIso(),
        },
        sourceDeviceId
      );
    }

    res.json({
      memos: allMemos,
      changedCount,
      serverTime: nowIso(),
    });
  });

  app.post('/api/memos', requireAuth, (req, res) => {
    const item = {
      ...req.body,
      id: req.body?.id || crypto.randomUUID(),
      createdAt: req.body?.createdAt || nowIso(),
      updatedAt: req.body?.updatedAt || nowIso(),
    };
    const { memo } = upsertMemoForUser(req.user.id, item);
    broadcastToUser(req.user.id, {
      type: 'memos_updated',
      memos: listUserMemos(req.user.id, true),
      serverTime: nowIso(),
    });
    res.status(201).json({ memo });
  });

  app.put('/api/memos/:id', requireAuth, (req, res) => {
    const existing = db
      .prepare('SELECT * FROM memos WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: '备忘不存在' });
    }
    const merged = {
      ...rowToMemo(existing),
      ...req.body,
      id: req.params.id,
      updatedAt: req.body?.updatedAt || nowIso(),
    };
    const { memo } = upsertMemoForUser(req.user.id, merged);
    broadcastToUser(req.user.id, {
      type: 'memos_updated',
      memos: listUserMemos(req.user.id, true),
      serverTime: nowIso(),
    });
    res.json({ memo });
  });

  app.delete('/api/memos/:id', requireAuth, (req, res) => {
    const existing = db
      .prepare('SELECT * FROM memos WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: '备忘不存在' });
    }
    const ts = nowIso();
    db.prepare('UPDATE memos SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      ts,
      ts,
      req.params.id,
      req.user.id
    );
    broadcastToUser(req.user.id, {
      type: 'memos_updated',
      memos: listUserMemos(req.user.id, true),
      serverTime: nowIso(),
    });
    res.json({ ok: true, id: req.params.id, deletedAt: ts });
  });

  return { app, server, wss, db };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3789);
  const { server } = createApp();
  server.listen(port, () => {
    console.log(`TopLeftMemo sync backend listening on http://0.0.0.0:${port}`);
  });
}
