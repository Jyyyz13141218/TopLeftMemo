import {
  formatShortCountdown,
  sortCompletedMemos,
  sortPendingMemos,
} from '../core/memoLogic.js';

const api = window.topLeftAPI;

let state = {
  memos: [],
  aiConfig: {},
  syncStatus: null,
  activeReminder: null,
  presets: {},
};

let ui = {
  expanded: false,
  pinned: false,
  hovering: false,
  activeView: 'main', // 'main' | 'account' | 'settings'
  tab: 'pending', // 'pending' | 'completed'
  authMode: 'login', // 'login' | 'register'
  collapseTimer: null,
  lastPlayedReminderId: null,
};

const el = {
  root: document.getElementById('root'),
  capsule: document.getElementById('capsule'),
  capsuleDot: document.getElementById('capsule-dot'),
  capsuleCount: document.getElementById('capsule-count'),
  capsuleCountdown: document.getElementById('capsule-countdown'),
  capsuleSyncDot: document.getElementById('capsule-sync-dot'),
  card: document.getElementById('card'),
  btnPin: document.getElementById('btn-pin'),
  syncBadge: document.getElementById('sync-badge'),
  btnSync: document.getElementById('btn-sync'),
  btnAccount: document.getElementById('btn-account'),
  btnAiOrganize: document.getElementById('btn-ai-organize'),
  btnSettings: document.getElementById('btn-settings'),
  viewMain: document.getElementById('view-main'),
  viewAccount: document.getElementById('view-account'),
  viewSettings: document.getElementById('view-settings'),
  inputTitle: document.getElementById('input-title'),
  selectPriority: document.getElementById('select-priority'),
  selectDdl: document.getElementById('select-ddl'),
  inputCustomDdl: document.getElementById('input-custom-ddl'),
  btnAdd: document.getElementById('btn-add'),
  tabPending: document.getElementById('tab-pending'),
  tabCompleted: document.getElementById('tab-completed'),
  countPending: document.getElementById('count-pending'),
  countCompleted: document.getElementById('count-completed'),
  btnClearCompleted: document.getElementById('btn-clear-completed'),
  memoList: document.getElementById('memo-list'),
  statusBar: document.getElementById('status-bar'),
  // Account
  btnCloseAccount: document.getElementById('btn-close-account'),
  accountLoggedOut: document.getElementById('account-logged-out'),
  accountLoggedIn: document.getElementById('account-logged-in'),
  authServerUrl: document.getElementById('auth-server-url'),
  authTabLogin: document.getElementById('auth-tab-login'),
  authTabRegister: document.getElementById('auth-tab-register'),
  authEmailWrap: document.getElementById('auth-email-wrap'),
  authEmail: document.getElementById('auth-email'),
  authAccountLabel: document.getElementById('auth-account-label'),
  authAccount: document.getElementById('auth-account'),
  authPassword: document.getElementById('auth-password'),
  authError: document.getElementById('auth-error'),
  btnAuthSubmit: document.getElementById('btn-auth-submit'),
  accountUsername: document.getElementById('account-username'),
  accountServer: document.getElementById('account-server'),
  accountConnPill: document.getElementById('account-conn-pill'),
  onlineDevicesList: document.getElementById('online-devices-list'),
  btnForceSync: document.getElementById('btn-force-sync'),
  btnLogout: document.getElementById('btn-logout'),
  // Settings
  btnCloseSettings: document.getElementById('btn-close-settings'),
  aiProvider: document.getElementById('ai-provider'),
  aiBaseUrl: document.getElementById('ai-base-url'),
  aiModel: document.getElementById('ai-model'),
  aiApiKey: document.getElementById('ai-api-key'),
  btnSaveAi: document.getElementById('btn-save-ai'),
  // Reminder
  reminderOverlay: document.getElementById('reminder-overlay'),
  remStage: document.getElementById('rem-stage'),
  remTitle: document.getElementById('rem-title'),
  remDue: document.getElementById('rem-due'),
  remNotes: document.getElementById('rem-notes'),
  remBtnComplete: document.getElementById('rem-btn-complete'),
  remBtnAck: document.getElementById('rem-btn-ack'),
};

function canCollapse() {
  if (ui.pinned) return false;
  if (ui.hovering) return false;
  if (ui.activeView !== 'main') return false;
  if (state.activeReminder) return false;
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'SELECT') return false;
  return true;
}

async function setExpanded(expanded) {
  if (ui.collapseTimer) {
    clearTimeout(ui.collapseTimer);
    ui.collapseTimer = null;
  }
  if (ui.expanded === expanded) return;
  ui.expanded = expanded;
  await api.setExpanded(expanded);
  el.capsule.classList.toggle('hidden', expanded);
  el.card.classList.toggle('hidden', !expanded);
}

function scheduleCollapse() {
  if (ui.collapseTimer) clearTimeout(ui.collapseTimer);
  ui.collapseTimer = setTimeout(() => {
    if (canCollapse()) {
      setExpanded(false);
    }
  }, 360);
}

function setStatusMessage(msg) {
  if (!msg) {
    el.statusBar.classList.add('hidden');
    el.statusBar.textContent = '';
    return;
  }
  el.statusBar.textContent = msg;
  el.statusBar.classList.remove('hidden');
}

function playReminderChime() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // Ignore audio errors
  }
}

function render() {
  const pending = sortPendingMemos(state.memos);
  const completed = sortCompletedMemos(state.memos);
  const nextDue = pending.find((m) => m.dueAt);

  // Capsule
  el.capsuleCount.textContent = `备忘 ${pending.length}`;
  el.capsuleDot.className = `status-dot ${
    state.activeReminder ? 'red' : pending.length === 0 ? 'green' : 'blue'
  }`;
  el.capsuleCountdown.textContent = nextDue?.dueAt
    ? formatShortCountdown(nextDue.dueAt)
    : '悬停展开';

  // Sync Status
  const sync = state.syncStatus;
  if (sync?.loggedIn) {
    const conn = sync.connectionState || 'offline';
    const onlineCount = sync.onlineDevices?.length || 0;
    el.capsuleSyncDot.className = `sync-dot ${conn}`;
    el.capsuleSyncDot.title = `已登录 ${sync.user?.username || ''} (${onlineCount}台在线)`;
    el.btnSync.classList.remove('hidden');
    el.syncBadge.className = `sync-badge ${conn === 'online' ? 'online' : conn === 'error' ? 'error' : ''}`;
    el.syncBadge.textContent =
      conn === 'online'
        ? `${sync.user?.username} · ${onlineCount}台在线`
        : sync.lastError || '连接同步中...';
  } else {
    el.capsuleSyncDot.className = 'sync-dot offline';
    el.capsuleSyncDot.title = '未登录云端同步';
    el.btnSync.classList.add('hidden');
    el.syncBadge.className = 'sync-badge offline';
    el.syncBadge.textContent = '本地模式 · 点击👤登录互联';
  }

  // Views
  el.viewMain.classList.toggle('hidden', ui.activeView !== 'main');
  el.viewAccount.classList.toggle('hidden', ui.activeView !== 'account');
  el.viewSettings.classList.toggle('hidden', ui.activeView !== 'settings');

  // Counts & Tabs
  el.countPending.textContent = String(pending.length);
  el.countCompleted.textContent = String(completed.length);
  el.tabPending.classList.toggle('active', ui.tab === 'pending');
  el.tabCompleted.classList.toggle('active', ui.tab === 'completed');
  el.btnClearCompleted.classList.toggle('hidden', ui.tab !== 'completed' || completed.length === 0);

  // Memo list
  const list = ui.tab === 'pending' ? pending : completed;
  el.memoList.innerHTML = '';
  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = ui.tab === 'pending' ? '暂无待办，保持专注 ✨' : '暂无已完成事项';
    el.memoList.appendChild(empty);
  } else {
    for (const item of list) {
      el.memoList.appendChild(createMemoRow(item));
    }
  }

  // Account panel
  renderAccountPanel();

  // Active Reminder Overlay
  if (state.activeReminder) {
    setExpanded(true);
    const { memo, stageHours } = state.activeReminder;
    const rid = `${memo.id}-${stageHours}`;
    if (ui.lastPlayedReminderId !== rid) {
      ui.lastPlayedReminderId = rid;
      playReminderChime();
    }
    el.reminderOverlay.classList.remove('hidden');
    el.remStage.textContent = `DDL 强提醒 · 提前 ${stageHours}h`;
    el.remTitle.textContent = memo.title;
    el.remDue.textContent = memo.dueAt
      ? `截止时间：${new Date(memo.dueAt).toLocaleString()} (${formatShortCountdown(memo.dueAt)})`
      : '';
    el.remNotes.textContent = memo.notes || '请手动确认当前节点：完成、延后或进入下一提醒节点。';
  } else {
    ui.lastPlayedReminderId = null;
    el.reminderOverlay.classList.add('hidden');
  }
}

function createMemoRow(item) {
  const row = document.createElement('div');
  row.className = 'memo-item';

  const check = document.createElement('input');
  check.type = 'checkbox';
  check.className = 'memo-check';
  check.checked = Boolean(item.isCompleted);
  check.addEventListener('change', () => api.toggleComplete(item.id));

  const content = document.createElement('div');
  content.className = 'memo-content';

  const titleRow = document.createElement('div');
  titleRow.className = 'memo-title-row';

  const title = document.createElement('span');
  title.className = `memo-title ${item.isCompleted ? 'completed' : ''}`;
  title.textContent = item.title;
  titleRow.appendChild(title);

  const priBadge = document.createElement('span');
  priBadge.className = `badge ${item.priority}`;
  priBadge.textContent = item.priority === 'high' ? '高' : item.priority === 'low' ? '低' : '中';
  titleRow.appendChild(priBadge);

  if (item.source === 'ai') {
    const aiBadge = document.createElement('span');
    aiBadge.className = 'badge ai';
    aiBadge.textContent = 'AI';
    titleRow.appendChild(aiBadge);
  }

  if (item.dueAt && !item.isCompleted) {
    const ddlBadge = document.createElement('span');
    ddlBadge.className = 'badge ddl';
    ddlBadge.textContent = formatShortCountdown(item.dueAt);
    ddlBadge.title = new Date(item.dueAt).toLocaleString();
    titleRow.appendChild(ddlBadge);
  }

  content.appendChild(titleRow);

  if (item.notes) {
    const notes = document.createElement('div');
    notes.className = 'memo-notes';
    notes.textContent = item.notes;
    content.appendChild(notes);
  }

  const delBtn = document.createElement('button');
  delBtn.className = 'memo-delete';
  delBtn.textContent = '✕';
  delBtn.title = '删除';
  delBtn.addEventListener('click', () => api.deleteMemo(item.id));

  row.appendChild(check);
  row.appendChild(content);
  row.appendChild(delBtn);
  return row;
}

function renderAccountPanel() {
  const sync = state.syncStatus;
  const loggedIn = Boolean(sync?.loggedIn);
  el.accountLoggedOut.classList.toggle('hidden', loggedIn);
  el.accountLoggedIn.classList.toggle('hidden', !loggedIn);

  if (!loggedIn) {
    if (!el.authServerUrl.value) {
      el.authServerUrl.value = sync?.serverUrl || 'http://localhost:3789';
    }
    const isReg = ui.authMode === 'register';
    el.authTabLogin.classList.toggle('active', !isReg);
    el.authTabRegister.classList.toggle('active', isReg);
    el.authEmailWrap.classList.toggle('hidden', !isReg);
    el.authAccountLabel.textContent = isReg ? '用户名（2-40字符）' : '用户名或邮箱';
    el.btnAuthSubmit.textContent = isReg ? '注册并开启多设备同步' : '登录并开启多设备同步';
  } else {
    el.accountUsername.textContent = sync.user?.username || '已登录用户';
    el.accountServer.textContent = sync.serverUrl;
    el.accountConnPill.textContent =
      sync.connectionState === 'online' ? '实时在线' : sync.connectionState === 'connecting' ? '连接中' : '离线';
    el.onlineDevicesList.innerHTML = '';
    const devices = sync.onlineDevices || [];
    if (devices.length === 0) {
      el.onlineDevicesList.innerHTML = '<div class="device-row">暂无在线设备</div>';
    } else {
      for (const dev of devices) {
        const div = document.createElement('div');
        div.className = 'device-row';
        const osLabel = dev.platform === 'darwin' ? 'macOS' : dev.platform === 'win32' ? 'Windows' : dev.platform;
        div.innerHTML = `<span>💻 ${escapeHtml(dev.deviceName || 'Desktop')}</span><span class="badge ddl">${escapeHtml(osLabel)}</span>`;
        el.onlineDevicesList.appendChild(div);
      }
    }
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

function resolveSelectedDueAt() {
  const opt = el.selectDdl.value;
  if (opt === 'none') return null;
  if (opt === 'custom') {
    const val = el.inputCustomDdl.value;
    return val ? new Date(val).toISOString() : null;
  }
  const hours = parseInt(opt, 10);
  if (Number.isNaN(hours)) return null;
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

async function handleAddMemo() {
  const title = el.inputTitle.value.trim();
  if (!title) return;
  const dueAt = resolveSelectedDueAt();
  await api.addMemo({
    title,
    priority: el.selectPriority.value,
    dueAt,
  });
  el.inputTitle.value = '';
  el.selectDdl.value = 'none';
  el.inputCustomDdl.classList.add('hidden');
}

// Event Listeners
el.root.addEventListener('mouseenter', () => {
  ui.hovering = true;
  setExpanded(true);
});
el.root.addEventListener('mouseleave', () => {
  ui.hovering = false;
  scheduleCollapse();
});

el.btnPin.addEventListener('click', () => {
  ui.pinned = !ui.pinned;
  el.btnPin.classList.toggle('active', ui.pinned);
});

el.btnAdd.addEventListener('click', handleAddMemo);
el.inputTitle.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleAddMemo();
});
el.selectDdl.addEventListener('change', () => {
  el.inputCustomDdl.classList.toggle('hidden', el.selectDdl.value !== 'custom');
});

el.tabPending.addEventListener('click', () => {
  ui.tab = 'pending';
  render();
});
el.tabCompleted.addEventListener('click', () => {
  ui.tab = 'completed';
  render();
});
el.btnClearCompleted.addEventListener('click', () => api.clearCompleted());

// Account Navigation & Actions
el.btnAccount.addEventListener('click', () => {
  ui.activeView = ui.activeView === 'account' ? 'main' : 'account';
  render();
});
el.btnCloseAccount.addEventListener('click', () => {
  ui.activeView = 'main';
  render();
});
el.authTabLogin.addEventListener('click', () => {
  ui.authMode = 'login';
  el.authError.classList.add('hidden');
  renderAccountPanel();
});
el.authTabRegister.addEventListener('click', () => {
  ui.authMode = 'register';
  el.authError.classList.add('hidden');
  renderAccountPanel();
});
el.btnAuthSubmit.addEventListener('click', async () => {
  el.authError.classList.add('hidden');
  const serverUrl = el.authServerUrl.value.trim() || 'http://localhost:3789';
  const account = el.authAccount.value.trim();
  const password = el.authPassword.value;
  try {
    if (ui.authMode === 'register') {
      await api.register({
        serverUrl,
        username: account,
        email: el.authEmail.value.trim(),
        password,
      });
    } else {
      await api.login({ serverUrl, account, password });
    }
    el.authPassword.value = '';
    setStatusMessage('登录成功，多设备同步已开启');
  } catch (err) {
    el.authError.textContent = err.message || '认证失败';
    el.authError.classList.remove('hidden');
  }
});
el.btnForceSync.addEventListener('click', () => api.syncNow());
el.btnSync.addEventListener('click', () => api.syncNow());
el.btnLogout.addEventListener('click', () => api.logout());

// AI Settings & Organize
el.btnSettings.addEventListener('click', () => {
  ui.activeView = ui.activeView === 'settings' ? 'main' : 'settings';
  if (ui.activeView === 'settings') {
    el.aiProvider.value = state.aiConfig.provider || 'deepseek';
    el.aiBaseUrl.value = state.aiConfig.baseURL || '';
    el.aiModel.value = state.aiConfig.model || '';
    el.aiApiKey.value = state.aiConfig.apiKey || '';
  }
  render();
});
el.btnCloseSettings.addEventListener('click', () => {
  ui.activeView = 'main';
  render();
});
el.aiProvider.addEventListener('change', () => {
  const preset = state.presets?.[el.aiProvider.value];
  if (preset) {
    el.aiBaseUrl.value = preset.defaultBaseURL;
    el.aiModel.value = preset.defaultModel;
  }
});
el.btnSaveAi.addEventListener('click', async () => {
  await api.saveAIConfig({
    provider: el.aiProvider.value,
    baseURL: el.aiBaseUrl.value.trim(),
    model: el.aiModel.value.trim(),
    apiKey: el.aiApiKey.value.trim(),
  });
  ui.activeView = 'main';
  setStatusMessage('AI 设置已保存');
  render();
});
el.btnAiOrganize.addEventListener('click', async () => {
  setStatusMessage('正在调用 AI 整理...');
  try {
    const res = await api.organizeWithAI();
    setStatusMessage(res.message);
  } catch (err) {
    setStatusMessage(err.message || 'AI 整理失败');
  }
});

// Strong Reminder Actions
el.remBtnComplete.addEventListener('click', () => {
  if (state.activeReminder) api.completeReminderNow(state.activeReminder.memo.id);
});
document.querySelectorAll('.snooze-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (state.activeReminder) {
      api.snoozeReminder(state.activeReminder.memo.id, Number(btn.dataset.min));
    }
  });
});
el.remBtnAck.addEventListener('click', () => {
  if (state.activeReminder) {
    api.ackReminderStage(state.activeReminder.memo.id, state.activeReminder.stageHours);
  }
});

// Bootstrap
api.onStateUpdate((nextState) => {
  state = { ...state, ...nextState };
  render();
});

api.getState().then((initial) => {
  state = { ...state, ...initial };
  render();
});
