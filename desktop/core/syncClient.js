import os from 'node:os';
import WebSocket from 'ws';
import { mergeLwwMemos } from './memoLogic.js';

export class SyncClient {
  constructor({ authConfig, onRemoteMemos, onStatusChange }) {
    this.authConfig = authConfig || {
      serverUrl: 'http://localhost:3789',
      token: '',
      user: null,
      deviceId: '',
    };
    this.onRemoteMemos = onRemoteMemos;
    this.onStatusChange = onStatusChange;
    this.ws = null;
    this.reconnectTimer = null;
    this.onlineDevices = [];
    this.connectionState = 'offline'; // 'offline' | 'connecting' | 'online' | 'error'
    this.lastError = '';
  }

  isLoggedIn() {
    return Boolean(this.authConfig?.token && this.authConfig?.serverUrl);
  }

  getStatus() {
    return {
      loggedIn: this.isLoggedIn(),
      serverUrl: this.authConfig?.serverUrl || 'http://localhost:3789',
      user: this.authConfig?.user || null,
      deviceId: this.authConfig?.deviceId || '',
      connectionState: this.connectionState,
      onlineDevices: this.onlineDevices,
      lastError: this.lastError,
    };
  }

  emitStatus() {
    this.onStatusChange?.(this.getStatus());
  }

  async register({ serverUrl, username, email, password }) {
    const base = normalizeUrl(serverUrl);
    const res = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `注册失败 (${res.status})`);
    }
    this.authConfig = {
      ...this.authConfig,
      serverUrl: base,
      token: data.token,
      user: data.user,
    };
    this.lastError = '';
    this.connectWebSocket();
    this.emitStatus();
    return this.authConfig;
  }

  async login({ serverUrl, account, password }) {
    const base = normalizeUrl(serverUrl);
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account,
        password,
        deviceId: this.authConfig.deviceId,
        deviceName: os.hostname(),
        platform: process.platform,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `登录失败 (${res.status})`);
    }
    this.authConfig = {
      ...this.authConfig,
      serverUrl: base,
      token: data.token,
      user: data.user,
    };
    this.lastError = '';
    this.connectWebSocket();
    this.emitStatus();
    return this.authConfig;
  }

  logout() {
    this.disconnectWebSocket();
    this.authConfig = {
      ...this.authConfig,
      token: '',
      user: null,
    };
    this.onlineDevices = [];
    this.connectionState = 'offline';
    this.lastError = '';
    this.emitStatus();
    return this.authConfig;
  }

  async syncMemos(localMemos) {
    if (!this.isLoggedIn()) return null;
    const base = normalizeUrl(this.authConfig.serverUrl);
    try {
      const res = await fetch(`${base}/api/memos/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.authConfig.token}`,
        },
        body: JSON.stringify({
          deviceId: this.authConfig.deviceId,
          memos: localMemos,
        }),
      });
      if (res.status === 401) {
        this.lastError = '登录已过期，请重新登录';
        this.connectionState = 'error';
        this.emitStatus();
        return null;
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `同步失败 (${res.status})`);
      }
      this.lastError = '';
      if (Array.isArray(data.memos)) {
        const merged = mergeLwwMemos(localMemos, data.memos);
        this.onRemoteMemos?.(merged);
        return merged;
      }
      return localMemos;
    } catch (err) {
      this.lastError = err.message || '网络同步失败';
      this.connectionState = 'error';
      this.emitStatus();
      return null;
    }
  }

  connectWebSocket() {
    this.disconnectWebSocket();
    if (!this.isLoggedIn()) return;

    const base = normalizeUrl(this.authConfig.serverUrl);
    const wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const params = new URLSearchParams({
      token: this.authConfig.token,
      deviceId: this.authConfig.deviceId || 'desktop',
      deviceName: os.hostname(),
      platform: process.platform,
    });

    this.connectionState = 'connecting';
    this.emitStatus();

    const ws = new WebSocket(`${wsBase}/ws?${params.toString()}`);
    this.ws = ws;

    ws.on('open', () => {
      this.connectionState = 'online';
      this.lastError = '';
      this.emitStatus();
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'connected' || msg.type === 'devices_updated') {
          this.onlineDevices = Array.isArray(msg.onlineDevices) ? msg.onlineDevices : [];
          this.emitStatus();
        } else if (msg.type === 'memos_updated' && Array.isArray(msg.memos)) {
          this.onRemoteMemos?.(msg.memos);
        }
      } catch {
        // Ignore invalid WS messages
      }
    });

    ws.on('close', (code) => {
      this.ws = null;
      if (code === 4001) {
        this.connectionState = 'error';
        this.lastError = '登录凭证无效或已过期';
        this.emitStatus();
        return;
      }
      this.connectionState = 'offline';
      this.emitStatus();
      if (this.isLoggedIn()) {
        this.reconnectTimer = setTimeout(() => this.connectWebSocket(), 5000);
      }
    });

    ws.on('error', () => {
      this.connectionState = 'error';
      this.lastError = '无法连接同步服务器';
      this.emitStatus();
    });
  }

  disconnectWebSocket() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}

function normalizeUrl(url) {
  return String(url || 'http://localhost:3789').trim().replace(/\/+$/, '');
}
