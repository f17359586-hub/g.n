const { app, BrowserWindow, Menu, ipcMain, dialog, shell, nativeImage } = require('electron');
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const root = path.join(app.getPath('userData'), 'suite'), autoDir = path.join(root, 'auto'), secFile = path.join(root, 'security.json');
fs.mkdirSync(autoDir, { recursive: true });
const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const wj = (f, o) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, f); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function pack(data, meta, pw) {
  const inner = JSON.stringify({ meta, data }), o = { format: 'billiard-suite-backup', v: 1, created: new Date().toISOString(), sha: sha(inner) };
  if (pw) {
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.scryptSync(pw, salt, 32), iv);
    const ct = Buffer.concat([c.update(inner, 'utf8'), c.final()]);
    o.enc = { salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64') }; o.ct = ct.toString('base64');
  } else o.inner = inner;
  return o;
}
function unpack(o, pw) {
  if (!o || o.format !== 'billiard-suite-backup') throw new Error('format');
  let inner = o.inner;
  if (o.enc) {
    const d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(pw || '', Buffer.from(o.enc.salt, 'base64'), 32), Buffer.from(o.enc.iv, 'base64'));
    d.setAuthTag(Buffer.from(o.enc.tag, 'base64'));
    inner = Buffer.concat([d.update(Buffer.from(o.ct, 'base64')), d.final()]).toString('utf8');
  }
  if (sha(inner) !== o.sha) throw new Error('checksum');
  return JSON.parse(inner);
}
const prune = (pre, keep) => { try { fs.readdirSync(autoDir).filter((f) => f.startsWith(pre)).sort().reverse().slice(keep).forEach((f) => fs.unlinkSync(path.join(autoDir, f))); } catch (e) {} };
ipcMain.handle('autosave', (e, data, meta, tag) => {
  const o = pack(data, meta), day = new Date().toISOString().slice(0, 10);
  if (tag) { wj(path.join(autoDir, `${tag}-${Date.now()}.json`), o); prune(tag + '-', 30); }
  else { wj(path.join(autoDir, 'latest.json'), o); wj(path.join(autoDir, `daily-${day}.json`), o); const d = getCfg().mirror; if (d) try { wj(path.join(d, 'billiard-latest.json'), o); wj(path.join(d, `billiard-${day}.json`), o); } catch (x) { return 'mirror'; } }
  return true;
});
ipcMain.handle('loadLatest', () => { try { return unpack(rj(path.join(autoDir, 'latest.json'), null)); } catch (e) { return null; } });
ipcMain.handle('listAuto', () => fs.readdirSync(autoDir).filter((f) => f.endsWith('.json')).map((f) => { const s = fs.statSync(path.join(autoDir, f)); return { name: f, size: s.size, mtime: s.mtimeMs }; }).sort((a, b) => b.mtime - a.mtime));
ipcMain.handle('readAuto', (e, n) => { try { if (!/^[\w.-]+\.json$/.test(n)) throw 0; return { ok: true, obj: unpack(rj(path.join(autoDir, n), null)) }; } catch (x) { return { err: 'read' }; } });
ipcMain.handle('saveBackup', async (e, data, meta, pw) => {
  const r = await dialog.showSaveDialog({ defaultPath: `GameNet-data-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'Backup', extensions: ['json'] }] });
  if (r.canceled) return { ok: false };
  fs.writeFileSync(r.filePath, JSON.stringify(pack(data, meta, pw))); return { ok: true, path: r.filePath };
});
ipcMain.handle('pickBackup', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'Backup', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  const o = rj(r.filePaths[0], null); if (!o || o.format !== 'billiard-suite-backup') return { err: 'format' };
  return { path: r.filePaths[0], enc: !!o.enc, created: o.created };
});
ipcMain.handle('readBackup', (e, p, pw) => { try { return { ok: true, obj: unpack(rj(p, null), pw) }; } catch (x) { return { err: x.message === 'format' || x.message === 'checksum' ? x.message : 'pw' }; } });
ipcMain.handle('openFolder', () => shell.openPath(root));
ipcMain.handle('version', () => app.getVersion());
const hp = (p, s) => crypto.scryptSync(p, Buffer.from(s, 'hex'), 32).toString('hex');
let fails = 0, until = 0;
ipcMain.handle('sec', () => { const c = rj(secFile, {}); return { pin: !!c.hash, lockMin: c.lockMin || 0 }; });
ipcMain.handle('checkPin', (e, p) => {
  const c = rj(secFile, {}); if (!c.hash) return { ok: true };
  if (Date.now() < until) return { ok: false, wait: Math.ceil((until - Date.now()) / 1000) };
  if (hp(String(p), c.salt) === c.hash) { fails = 0; return { ok: true }; }
  if (++fails >= 5) { until = Date.now() + 30000; fails = 0; return { ok: false, wait: 30 }; }
  return { ok: false };
});
ipcMain.handle('setPin', (e, o, n) => {
  const c = rj(secFile, {});
  if (c.hash && hp(String(o), c.salt) !== c.hash) return { ok: false };
  if (!n) { delete c.hash; delete c.salt; } else { c.salt = crypto.randomBytes(16).toString('hex'); c.hash = hp(String(n), c.salt); }
  wj(secFile, c); return { ok: true };
});
ipcMain.handle('setLock', (e, m) => { const c = rj(secFile, {}); c.lockMin = +m || 0; wj(secFile, c); return true; });

const cfgFile = path.join(root, 'config.json');
const getCfg = () => ({ name: 'Game Net', a: '#a78bfa', b: '#6366f1', bg: '#0a0b12', zoom: 1, sec: 30, mirror: '', icon: '', ...rj(cfgFile, {}) });
function applyCfg() { const c = getCfg(); win.setTitle(c.name); win.webContents.setZoomFactor(+c.zoom || 1); if (c.icon) win.setIcon(nativeImage.createFromDataURL(c.icon)); }
ipcMain.handle('cfg', () => getCfg());
ipcMain.handle('setCfg', (e, p) => { wj(cfgFile, { ...getCfg(), ...p }); applyCfg(); return getCfg(); });
ipcMain.handle('pickDir', async () => { const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
ipcMain.handle('pickIcon', async () => { const r = await dialog.showOpenDialog({ filters: [{ name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'ico'] }], properties: ['openFile'] }); if (r.canceled) return null; const i = nativeImage.createFromPath(r.filePaths[0]); return i.isEmpty() ? null : i.resize({ width: 256 }).toDataURL(); });
ipcMain.handle('saveCsv', async (e, text) => { const r = await dialog.showSaveDialog({ defaultPath: 'history.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] }); if (r.canceled) return false; fs.writeFileSync(r.filePath, '\ufeff' + text); return true; });

let win;
function create() {
  win = new BrowserWindow({ width: 1440, height: 880, minWidth: 1100, minHeight: 700, backgroundColor: '#0b1020', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.once('ready-to-show', () => { applyCfg(); win.maximize(); win.show(); });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('file:')) e.preventDefault(); });
}
function updater(manual) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) { if (manual) dialog.showMessageBox({ message: 'به‌روزرسانی خودکار فقط در نسخه نصبی فعال است.' }); return; }
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('update-downloaded', () => dialog.showMessageBox({ type: 'info', buttons: ['راه‌اندازی مجدد', 'بعداً'], message: 'نسخه جدید آماده است.' }).then((r) => { if (r.response === 0) autoUpdater.quitAndInstall(); }));
  autoUpdater.on('update-not-available', () => { if (manual) dialog.showMessageBox({ message: 'نسخه شما آخرین نسخه است.' }); });
  autoUpdater.on('error', () => { if (manual) dialog.showMessageBox({ message: 'بررسی به‌روزرسانی ناموفق بود.' }); });
  autoUpdater.checkForUpdates().catch(() => {});
}
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  create();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'فایل', submenu: [{ label: 'خروجی و اشتراک‌گذاری…', click: () => win.webContents.send('menu', 'backup') }, { label: 'پوشه داده‌ها', click: () => shell.openPath(root) }, { type: 'separator' }, { role: 'quit', label: 'خروج' }] },
    { label: 'نما', submenu: [{ role: 'togglefullscreen', label: 'تمام‌صفحه' }, { role: 'zoomIn', label: 'بزرگ‌نمایی' }, { role: 'zoomOut', label: 'کوچک‌نمایی' }, { role: 'resetZoom', label: 'اندازه عادی' }] },
    { label: 'راهنما', submenu: [{ label: 'بررسی به‌روزرسانی', click: () => updater(true) }, { label: 'درباره', click: () => dialog.showMessageBox({ message: 'Game Net v' + app.getVersion() }) }] }
  ]));
  setTimeout(() => updater(false), 5000);
});
app.on('window-all-closed', () => app.quit());
