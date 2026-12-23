const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('node:path');

app.commandLine.appendSwitch('force_high_performance_gpu');
// Lets machines without a graphics card draw the game in software.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

function open() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, autoHideMenuBar: true, backgroundColor: '#0b1216', show: false, title: 'Thalassa',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.on('swipe', (_, d) => win.webContents.send('swipe', d));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https:')) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, '../dist/index.html'));
}

ipcMain.on('fullscreen', (e) => { const w = BrowserWindow.fromWebContents(e.sender); w?.setFullScreen(!w.isFullScreen()); });

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'toggleDevTools' }] }, { role: 'windowMenu' },
  ]));
  open();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) open(); });
});
app.on('window-all-closed', () => app.quit());
