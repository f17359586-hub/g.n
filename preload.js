const { contextBridge, ipcRenderer: r } = require('electron');
const i = (c, ...a) => r.invoke(c, ...a);
contextBridge.exposeInMainWorld('bridge', {
  autosave: (d, m, t) => i('autosave', d, m, t), loadLatest: () => i('loadLatest'),
  listAuto: () => i('listAuto'), readAuto: (n) => i('readAuto', n),
  saveBackup: (d, m, p) => i('saveBackup', d, m, p), pickBackup: () => i('pickBackup'),
  readBackup: (p, w) => i('readBackup', p, w), openFolder: () => i('openFolder'),
  sec: () => i('sec'), checkPin: (p) => i('checkPin', p), setPin: (o, n) => i('setPin', o, n),
  setLock: (m) => i('setLock', m), version: () => i('version'),
  cfg: () => i('cfg'), setCfg: (p) => i('setCfg', p), pickDir: () => i('pickDir'), pickIcon: () => i('pickIcon'), saveCsv: (t) => i('saveCsv', t),
  onMenu: (f) => r.on('menu', (e, c) => f(c))
});
