const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  openHtbAcademyLogin: () => ipcRenderer.invoke('htb:open-login'),
  clearHtbAcademySession: () => ipcRenderer.invoke('htb:clear-session'),
  isElectron: true,
});
