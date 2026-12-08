const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desk', {
  call: (action, input) => ipcRenderer.invoke('desk', action, input),
  status: (callback) => ipcRenderer.on('status', (_, text) => callback(text)),
})
