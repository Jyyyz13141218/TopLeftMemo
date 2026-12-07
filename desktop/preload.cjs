const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('topLeftAPI', {
  getState: () => ipcRenderer.invoke('state:get'),
  setExpanded: (expanded) => ipcRenderer.invoke('window:set-expanded', expanded),
  addMemo: (payload) => ipcRenderer.invoke('memo:add', payload),
  toggleComplete: (id) => ipcRenderer.invoke('memo:toggle-complete', id),
  deleteMemo: (id) => ipcRenderer.invoke('memo:delete', id),
  clearCompleted: () => ipcRenderer.invoke('memo:clear-completed'),
  completeReminderNow: (id) => ipcRenderer.invoke('reminder:complete-now', id),
  snoozeReminder: (id, minutes) => ipcRenderer.invoke('reminder:snooze', { id, minutes }),
  ackReminderStage: (id, stageHours) => ipcRenderer.invoke('reminder:ack-stage', { id, stageHours }),
  saveAIConfig: (config) => ipcRenderer.invoke('ai:save-config', config),
  organizeWithAI: () => ipcRenderer.invoke('ai:organize'),
  register: (payload) => ipcRenderer.invoke('auth:register', payload),
  login: (payload) => ipcRenderer.invoke('auth:login', payload),
  logout: () => ipcRenderer.invoke('auth:logout'),
  syncNow: () => ipcRenderer.invoke('sync:now'),
  onStateUpdate: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state:update', listener);
    return () => ipcRenderer.removeListener('state:update', listener);
  },
});
