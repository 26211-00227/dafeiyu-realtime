const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fishDesktop', {
  run: (key, query) => ipcRenderer.invoke('fish:action', key, query),
  capture: () => ipcRenderer.invoke('fish:capture'),
});
