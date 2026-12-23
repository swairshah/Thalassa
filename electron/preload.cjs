const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shell', {
  fullscreen: () => ipcRenderer.send('fullscreen'),
  onSwipe: (f) => ipcRenderer.on('swipe', (_, d) => f(d)),
});
