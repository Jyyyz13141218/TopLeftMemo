import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, screen, Tray } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createMemoItem,
  findMostUrgentReminder,
  mergeLwwMemos,
  sortPendingMemos,
} from './core/memoLogic.js';
import { SyncClient } from './core/syncClient.js';
import { AI_PRESETS, organizeMemosWithAI } from './core/aiClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CAPSULE_SIZE = { width: 236, height: 40 };
const EXPANDED_SIZE = { width: 376, height: 560 };

let mainWindow = null;
let tray = null;
let isExpanded = false;
let isQuitting = false;
let memos = [];
let aiConfig = {
  provider: 'deepseek',
  baseURL: AI_PRESETS.deepseek.defaultBaseURL,
  apiKey: '',
  model: AI_PRESETS.deepseek.defaultModel,
};
let authConfig = null;
let syncClient = null;
let isWritingLocally = false;
let lastReminderId = null;

function getDataDir() {
  return app.getPath('userData');
}

function getMemosFile() {
  return path.join(getDataDir(), 'memos.json');
}

function getAIConfigFile() {
  return path.join(getDataDir(), 'ai_config.json');
}

function getAuthConfigFile() {
  return path.join(getDataDir(), 'auth_config.json');
}

function loadJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadAllState() {
  const db = loadJson(getMemosFile(), { version: 1, memos: [] });
  memos = Array.isArray(db.memos) ? db.memos : [];
  if (!fs.existsSync(getMemosFile())) {
    saveJsonAtomic(getMemosFile(), { version: 1, memos });
  }

  aiConfig = {
    ...aiConfig,
    ...loadJson(getAIConfigFile(), {}),
  };

  const loadedAuth = loadJson(getAuthConfigFile(), {});
  authConfig = {
    serverUrl: loadedAuth.serverUrl || 'http://localhost:3789',
    token: loadedAuth.token || '',
    user: loadedAuth.user || null,
    deviceId: loadedAuth.deviceId || crypto.randomUUID(),
  };
  saveJsonAtomic(getAuthConfigFile(), authConfig);
}

function persistMemos({ syncToCloud = true } = {}) {
  isWritingLocally = true;
  try {
    saveJsonAtomic(getMemosFile(), { version: 1, memos });
  } finally {
    setTimeout(() => {
      isWritingLocally = false;
    }, 150);
  }
  broadcastStateToRenderer();
  if (syncToCloud && syncClient?.isLoggedIn()) {
    syncClient.syncMemos(memos);
  }
}

function broadcastStateToRenderer() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const activeReminder = findMostUrgentReminder(memos);
  if (activeReminder) {
    const rid = `${activeReminder.memo.id}-${activeReminder.stageHours}`;
    if (rid !== lastReminderId) {
      lastReminderId = rid;
      if (!isExpanded) {
        setWindowExpanded(true);
      }
      mainWindow.showInactive?.() ?? mainWindow.show();
      if (Notification.isSupported()) {
        new Notification({
          title: `DDL 强提醒（提前 ${activeReminder.stageHours}h）`,
          body: activeReminder.memo.title,
        }).show();
      }
    }
  } else {
    lastReminderId = null;
  }

  mainWindow.webContents.send('state:update', {
    memos,
    aiConfig,
    syncStatus: syncClient ? syncClient.getStatus() : null,
    activeReminder,
    platform: process.platform,
  });
}

function getTopLeftPosition(size) {
  const workArea = screen.getPrimaryDisplay().workArea;
  const x = workArea.x + 14;
  const y = process.platform === 'darwin' ? workArea.y + 8 : workArea.y + 12;
  return { x, y, width: size.width, height: size.height };
}

function setWindowExpanded(expanded) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  isExpanded = Boolean(expanded);
  const size = isExpanded ? EXPANDED_SIZE : CAPSULE_SIZE;
  const bounds = getTopLeftPosition(size);
  mainWindow.setBounds(bounds, false);
}

function createTrayIcon() {
  // 16x16 simple blue/white rounded dot PNG encoded in base64
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
    <rect x="1" y="1" width="14" height="14" rx="4" fill="#2563eb"/>
    <circle cx="8" cy="8" r="3.2" fill="#ffffff"/>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

function setupTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('TopLeftMemo');
  const menu = Menu.buildFromTemplate([
    {
      label: '显示 / 隐藏悬浮窗',
      click: () => {
        if (!mainWindow) return;
        if (mainWindow.isVisible()) mainWindow.hide();
        else mainWindow.show();
      },
    },
    {
      label: '展开 / 收起面板',
      click: () => setWindowExpanded(!isExpanded),
    },
    {
      label: '立即云端同步',
      click: () => {
        if (syncClient?.isLoggedIn()) syncClient.syncMemos(memos);
      },
    },
    { type: 'separator' },
    {
      label: '退出 TopLeftMemo',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (!mainWindow) return;
    if (!mainWindow.isVisible()) mainWindow.show();
    setWindowExpanded(!isExpanded);
  });
}

function createWindow() {
  const initialBounds = getTopLeftPosition(CAPSULE_SIZE);
  mainWindow = new BrowserWindow({
    ...initialBounds,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.platform === 'darwin') {
    mainWindow.setAlwaysOnTop(true, 'floating');
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    broadcastStateToRenderer();
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function watchMemosFile() {
  const file = getMemosFile();
  try {
    fs.watch(path.dirname(file), (_eventType, filename) => {
      if (filename === 'memos.json' && !isWritingLocally) {
        const db = loadJson(file, null);
        if (db && Array.isArray(db.memos)) {
          memos = mergeLwwMemos(memos, db.memos);
          broadcastStateToRenderer();
          if (syncClient?.isLoggedIn()) {
            syncClient.syncMemos(memos);
          }
        }
      }
    });
  } catch {
    // Ignore watch errors on unsupported FS
  }
}

function registerIpcHandlers() {
  ipcMain.handle('state:get', () => ({
    memos,
    aiConfig,
    syncStatus: syncClient ? syncClient.getStatus() : null,
    activeReminder: findMostUrgentReminder(memos),
    platform: process.platform,
    presets: AI_PRESETS,
  }));

  ipcMain.handle('window:set-expanded', (_e, expanded) => {
    setWindowExpanded(expanded);
    return isExpanded;
  });

  ipcMain.handle('memo:add', (_e, payload) => {
    if (!payload?.title?.trim()) return memos;
    const item = createMemoItem({
      title: payload.title,
      notes: payload.notes || '',
      priority: payload.priority || 'medium',
      dueAt: payload.dueAt || null,
      reminderHours: payload.reminderHours || [24, 12, 3],
      source: 'user',
    });
    memos = [item, ...memos];
    persistMemos();
    return memos;
  });

  ipcMain.handle('memo:toggle-complete', (_e, id) => {
    const now = new Date().toISOString();
    memos = memos.map((m) => {
      if (m.id !== id) return m;
      const nextCompleted = !m.isCompleted;
      return {
        ...m,
        isCompleted: nextCompleted,
        completedAt: nextCompleted ? now : null,
        snoozedUntil: null,
        updatedAt: now,
      };
    });
    persistMemos();
    return memos;
  });

  ipcMain.handle('memo:delete', (_e, id) => {
    const now = new Date().toISOString();
    memos = memos.map((m) => (m.id === id ? { ...m, deletedAt: now, updatedAt: now } : m));
    persistMemos();
    return memos;
  });

  ipcMain.handle('memo:clear-completed', () => {
    const now = new Date().toISOString();
    memos = memos.map((m) => (m.isCompleted && !m.deletedAt ? { ...m, deletedAt: now, updatedAt: now } : m));
    persistMemos();
    return memos;
  });

  ipcMain.handle('reminder:complete-now', (_e, id) => {
    const now = new Date().toISOString();
    memos = memos.map((m) =>
      m.id === id ? { ...m, isCompleted: true, completedAt: now, snoozedUntil: null, updatedAt: now } : m
    );
    persistMemos();
    return memos;
  });

  ipcMain.handle('reminder:snooze', (_e, { id, minutes }) => {
    const now = new Date();
    const snoozedUntil = new Date(now.getTime() + Number(minutes || 60) * 60000).toISOString();
    memos = memos.map((m) =>
      m.id === id ? { ...m, snoozedUntil, updatedAt: now.toISOString() } : m
    );
    persistMemos();
    return memos;
  });

  ipcMain.handle('reminder:ack-stage', (_e, { id, stageHours }) => {
    const now = new Date().toISOString();
    memos = memos.map((m) => {
      if (m.id !== id) return m;
      const stages = Array.isArray(m.triggeredStages) ? [...m.triggeredStages] : [];
      if (!stages.includes(stageHours)) stages.push(stageHours);
      return { ...m, triggeredStages: stages, snoozedUntil: null, updatedAt: now };
    });
    persistMemos();
    return memos;
  });

  ipcMain.handle('ai:save-config', (_e, nextConfig) => {
    aiConfig = { ...aiConfig, ...nextConfig };
    saveJsonAtomic(getAIConfigFile(), aiConfig);
    broadcastStateToRenderer();
    return aiConfig;
  });

  ipcMain.handle('ai:organize', async () => {
    const pending = sortPendingMemos(memos);
    const result = await organizeMemosWithAI(pending, aiConfig);
    const now = new Date().toISOString();
    const updateMap = new Map(result.updates.map((u) => [u.id, u]));
    memos = memos.map((m) => {
      const upd = updateMap.get(m.id);
      if (!upd) return m;
      return {
        ...m,
        priority: ['high', 'medium', 'low'].includes(upd.priority) ? upd.priority : m.priority,
        notes: upd.notes ? upd.notes : m.notes,
        dueAt: upd.dueAt ? upd.dueAt : m.dueAt,
        updatedAt: now,
        source: 'ai',
      };
    });
    persistMemos();
    return { message: result.message };
  });

  ipcMain.handle('auth:register', async (_e, payload) => {
    authConfig = await syncClient.register(payload);
    saveJsonAtomic(getAuthConfigFile(), authConfig);
    await syncClient.syncMemos(memos);
    return syncClient.getStatus();
  });

  ipcMain.handle('auth:login', async (_e, payload) => {
    authConfig = await syncClient.login(payload);
    saveJsonAtomic(getAuthConfigFile(), authConfig);
    await syncClient.syncMemos(memos);
    return syncClient.getStatus();
  });

  ipcMain.handle('auth:logout', () => {
    authConfig = syncClient.logout();
    saveJsonAtomic(getAuthConfigFile(), authConfig);
    return syncClient.getStatus();
  });

  ipcMain.handle('sync:now', async () => {
    if (!syncClient.isLoggedIn()) return syncClient.getStatus();
    await syncClient.syncMemos(memos);
    return syncClient.getStatus();
  });
}

app.setName('TopLeftMemo');

app.whenReady().then(() => {
  loadAllState();

  syncClient = new SyncClient({
    authConfig,
    onRemoteMemos: (remoteMemos) => {
      memos = mergeLwwMemos(memos, remoteMemos);
      persistMemos({ syncToCloud: false });
    },
    onStatusChange: () => {
      broadcastStateToRenderer();
    },
  });

  createWindow();
  setupTray();
  watchMemosFile();
  registerIpcHandlers();

  if (syncClient.isLoggedIn()) {
    syncClient.connectWebSocket();
    syncClient.syncMemos(memos);
  }

  setInterval(() => {
    broadcastStateToRenderer();
  }, 15000);
});

app.on('before-quit', () => {
  isQuitting = true;
  syncClient?.disconnectWebSocket();
});
