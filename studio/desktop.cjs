const { app, BrowserWindow, dialog, ipcMain, desktopCapturer, shell } = require('electron');
const path = require('node:path');
const { plan, copy } = require('./organize.cjs');
let win;
async function allow(message) {
  const result = await dialog.showMessageBox(win, {
    type: 'question',
    title: '白璃 · 操作确认',
    message,
    buttons: ['取消', '继续'],
    defaultId: 0,
    cancelId: 0,
  });
  return result.response === 1;
}
app.whenReady().then(async () => {
  await import('../server/env.mjs');
  const url = 'http://127.0.0.1:' + Number(process.env.PORT || 8765) + '/?desktop=1';
  win = new BrowserWindow({
    width: 440,
    height: 700,
    transparent: true,
    frame: false,
    backgroundColor: '#00000000',
    resizable: false,
    alwaysOnTop: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  const wc = win.webContents;
  function check(e) {
    if (e.sender !== wc || e.senderFrame !== wc.mainFrame || e.senderFrame.url !== url)
      throw Error('无权访问');
  }
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (event) => event.preventDefault());
  wc.on('will-redirect', (event) => event.preventDefault());
  wc.session.setPermissionRequestHandler(async (sender, permission, respond, details) => {
    if (sender !== wc || wc.getURL() !== url || permission !== 'media') return respond(false);
    respond(
      await allow('允许本次使用' + (details.mediaTypes?.includes('video') ? '摄像头' : '麦克风') + '？'),
    );
  });
  ipcMain.handle('fish:capture', async (event) => {
    check(event);
    if (!(await allow('截取主屏幕一次并在本地预览？画面可能包含个人信息。'))) return '';
    win.hide();
    try {
      await new Promise((resolve) => setTimeout(resolve, 280));
      const screens = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1560, height: 1040 },
      });
      const primary = String(require('electron').screen.getPrimaryDisplay().id);
      const source =
        screens.find((s) => s.display_id === primary) || (screens.length === 1 ? screens[0] : null);
      if (!source) throw Error('未找到主屏幕');
      return 'data:image/jpeg;base64,' + source.thumbnail.toJPEG(87).toString('base64');
    } finally {
      win.show();
    }
  });
  ipcMain.handle('fish:action', async (e, key, q) => {
    check(e);
    if (key === '整理文件' || key === '项目') {
      const r = await dialog.showOpenDialog(win, {
        properties: ['openDirectory'],
        title: key === '项目' ? '选择项目文件夹' : '选择待分类的文件夹（仅复制）',
      });
      if (r.canceled) return '已取消';
      const dir = r.filePaths[0];
      if (key === '项目') {
        if (!(await allow('使用 VS Code 打开此项目？仅打开你信任的目录。\n' + dir))) return '已取消';
        const uri = require('node:url').pathToFileURL(dir).pathname;
        await shell.openExternal('vscode://file' + uri);
        return '已请求 VS Code 打开项目';
      }
      const items = await plan(dir);
      if (!items.length) return '此文件夹没有可分类的文档、图片、影音或压缩包。';
      if (!(await allow('将 ' + dir + ' 里的 ' + items.length + ' 个文件复制到新的分类子文件夹？原件保留。')))
        return '已取消';
      const result = await copy(dir, items);
      return '已复制 ' + result.count + ' 个文件到 ' + result.dest;
    }
    const destinations = new Map([
      ['微信', 'weixin://'],
      ['网易云音乐', 'orpheus://'],
      ['浏览器', 'https://www.bing.com/'],
      ['搜索', 'https://www.bing.com/search?q=' + encodeURIComponent(String(q || '').slice(0, 240))],
    ]);
    if (
      !destinations.has(key) ||
      !(await allow(key === '搜索' ? '使用必应搜索 ' + String(q).slice(0, 240) + '？' : '打开' + key + '？'))
    )
      return '已取消';
    await shell.openExternal(destinations.get(key));
    return '已请求打开' + key;
  });
  try {
    await win.loadURL(url);
  } catch {
    dialog.showErrorBox('大肥鱼', '请先运行 start.bat，服务就绪后再打开桌面窗口。');
    app.quit();
  }
});
app.on('window-all-closed', () => app.quit());
