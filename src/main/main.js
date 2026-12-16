'use strict';

const { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');
const excel = require('./excel');
const idcard = require('./idcard');

// Keep data next to the program in "portable" mode, otherwise in the user's AppData folder.
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
const dataRoot = process.env.FD_DATA_DIR || (portableDir ? path.join(portableDir, 'FamiliesData') : app.getPath('userData'));
const DB_FILE = path.join(dataRoot, 'data', 'families.db');
const BACKUP_DIR = path.join(dataRoot, 'backups');
const CONFIG_FILE = path.join(dataRoot, 'config.json');

const LOG_FILE = path.join(dataRoot, 'logs', 'main.log');

let win = null;
let store = null;
let backupTimer = null;

// ---------------------------------------------------------------- diagnostics
// Every start and every error is written to logs/main.log so problems on other computers can be diagnosed.
function log(...parts) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    const line = parts.map(x => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ');
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${line}\n`);
  } catch (_) { /* logging must never break the program */ }
}

function readConfigRaw() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (_) { return {}; }
}
function writeConfigRaw(values) {
  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify({ ...readConfigRaw(), ...values }, null, 2));
  } catch (e) { log('config write failed', e); }
}

// Safe mode = no graphics acceleration. Used automatically after a graphics crash (old or missing
// graphics drivers are the most common reason an Electron program shows a blank window or closes on start),
// or on request with the "--safe-mode" switch (see "Families Data - Safe Mode.cmd").
const SAFE_MODE = process.argv.includes('--safe-mode') || readConfigRaw().disable_gpu === true;
if (SAFE_MODE) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
}
log('start', { version: app.getVersion(), electron: process.versions.electron, os: `${process.platform} ${require('os').release()}`, arch: process.arch, safeMode: SAFE_MODE });

process.on('uncaughtException', err => {
  log('uncaughtException', err);
  try { dialog.showErrorBox('Families Data', `حدث خطأ غير متوقع / Unexpected error:\n\n${err.message}\n\n${LOG_FILE}`); } catch (_) { /* ignore */ }
});
process.on('unhandledRejection', err => log('unhandledRejection', err));

let gpuCrashes = 0;
app.on('child-process-gone', (_e, details) => {
  log('child-process-gone', details);
  if (details.type === 'GPU' && details.reason !== 'clean-exit' && !SAFE_MODE && ++gpuCrashes >= 1) {
    // switch to safe mode permanently and restart
    writeConfigRaw({ disable_gpu: true });
    log('GPU crashed: restarting in safe mode');
    app.relaunch({ args: process.argv.slice(1).concat(['--safe-mode']) });
    app.exit(0);
  }
});

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    title: 'Families Data',
    backgroundColor: '#f4f6f9',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  setupSerial(win.webContents.session);
  win.webContents.on('did-fail-load', (_e, code, desc) => log('did-fail-load', code, desc));
  win.webContents.on('render-process-gone', (_e, details) => {
    log('render-process-gone', details);
    if (details.reason === 'clean-exit') return;
    const r = dialog.showMessageBoxSync(win, {
      type: 'error', title: 'Families Data',
      message: 'توقفت واجهة البرنامج بشكل غير متوقع. سيتم إعادة تحميلها.\nThe window stopped unexpectedly and will be reloaded.',
      buttons: ['إعادة التحميل / Reload', 'إعادة التشغيل بالوضع الآمن / Restart in safe mode'],
    });
    if (r === 1) { writeConfigRaw({ disable_gpu: true }); app.relaunch({ args: process.argv.slice(1).concat(['--safe-mode']) }); app.exit(0); return; }
    win.reload();
  });
  win.on('unresponsive', () => log('window unresponsive'));
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) log('renderer error', message); });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  if (process.env.FD_DEVTOOLS) win.webContents.openDevTools();
}

// USB barcode scanners in "virtual COM port" mode are read with the Web Serial API.
let lastSerialPortId = null;
function setupSerial(ses) {
  const ALLOWED = new Set(['serial', 'clipboard-sanitized-write', 'clipboard-read']);
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission));
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(ALLOWED.has(permission)));
  ses.setDevicePermissionHandler(details => details.deviceType === 'serial');
  ses.on('select-serial-port', (event, ports, _wc, callback) => {
    event.preventDefault();
    const label = p => `${p.displayName || ''} ${p.portName || ''} ${p.vendorId || ''}`;
    const pick = ports.find(p => p.portId === lastSerialPortId)
      || ports.find(p => /scan|barcode|honeywell|zebra|symbol|datalogic|newland|netum|eyoyo|tera|inateck|zkteco|sunmi/i.test(label(p)))
      || ports.find(p => /usb/i.test(label(p)))
      || ports[0];
    if (pick) lastSerialPortId = pick.portId;
    callback(pick ? pick.portId : '');
  });
}

/** Renders an image file as RGBA at the given width (used for decoding the ID barcode from a photo). */
function imageRenderer(file) {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return null;
  const { width } = img.getSize();
  const render = w => {
    const r = w === width ? img : img.resize({ width: Math.round(w), quality: 'best' });
    const { width: rw, height: rh } = r.getSize();
    const bgra = r.toBitmap();
    const data = new Uint8ClampedArray(bgra.length);
    for (let i = 0; i < bgra.length; i += 4) { data[i] = bgra[i + 2]; data[i + 1] = bgra[i + 1]; data[i + 2] = bgra[i]; data[i + 3] = 255; }
    return { data, width: rw, height: rh };
  };
  return { render, width };
}

// Methods of Service that the UI may call directly (only while logged in).
const SERVICE_METHODS = [
  'currentUser', 'changePassword',
  'listUsers', 'saveUser', 'deleteUser', 'listAudit',
  'listCriteria', 'saveCriterion', 'deleteCriterion', 'listSections', 'saveSection', 'deleteSection', 'addFormCriteria',
  'listAidTypes', 'saveAidType', 'deleteAidType',
  'getFamily', 'saveFamily', 'findByNationalId', 'nextFileNo', 'archiveFamily', 'restoreFamily', 'deleteFamilyPermanently',
  'recordDistribution', 'deleteDistribution', 'listDistributions',
  'filterFields', 'searchFamilies', 'listSavedFilters', 'saveFilter', 'deleteSavedFilter', 'stats',
];

function wrap(fn) {
  return async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (e) {
      if (!e.code) console.error(e);
      return { ok: false, code: e.code || 'unexpected_error', extra: e.extra || e.message };
    }
  };
}

const svc = () => store.requireService();

function registerIpc() {
  for (const m of SERVICE_METHODS) {
    ipcMain.handle(`svc:${m}`, wrap((...args) => {
      if (m === 'currentUser') return store.service ? store.service.currentUser() : null;
      return svc()[m](...args);
    }));
  }

  // ---------------- session
  ipcMain.handle('svc:login', wrap(async (u, p) => {
    const user = await store.login(u, p);
    try { store.backups.runDaily(); } catch (e) { console.error(e); }
    return user;
  }));
  ipcMain.handle('svc:logout', wrap(() => { store.logout(); return true; }));
  ipcMain.handle('auth:status', wrap(() => store.status()));
  ipcMain.handle('auth:recover', wrap((key, u, p) => store.recover(key, u, p)));
  ipcMain.handle('auth:newRecoveryKey', wrap(() => store.newRecoveryKey()));
  ipcMain.handle('auth:confirmRecovery', wrap(() => store.confirmRecoverySaved()));
  ipcMain.handle('auth:saveRecoveryFile', wrap(async key => {
    svc().require('admin');
    const r = await dialog.showSaveDialog(win, { defaultPath: 'families-data-recovery-key.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, `Families Data - Recovery key\r\n${new Date().toISOString().slice(0, 10)}\r\n\r\n${key}\r\n`);
    return r.filePath;
  }));

  ipcMain.handle('app:info', wrap(() => ({
    version: app.getVersion(), dataDir: dataRoot, dbFile: DB_FILE, backupDir: BACKUP_DIR, logFile: LOG_FILE,
    arch: process.arch, safeMode: SAFE_MODE, ...store.status(),
  })));

  // ---------------- settings (plain config file, readable before login)
  ipcMain.handle('settings:get', wrap(() => {
    const c = store.config.all();
    return {
      lang: c.lang === 'en' ? 'en' : 'ar', org_name: c.org_name, backup_keep: Number(c.backup_keep), backup_extra_dir: c.backup_extra_dir,
      last_backup: c.last_backup, auto_lock_minutes: Number(c.auto_lock_minutes), recovery_confirmed: !!c.recovery_confirmed,
    };
  }));
  ipcMain.handle('settings:setLang', wrap(l => { if (['ar', 'en'].includes(l)) store.config.set({ lang: l }); return true; }));
  ipcMain.handle('settings:save', wrap(s => {
    svc().require('admin');
    const v = {};
    if (s.org_name !== undefined) v.org_name = String(s.org_name);
    if (s.backup_keep !== undefined) v.backup_keep = Math.max(1, Math.min(365, Number(s.backup_keep) || 30));
    if (s.backup_extra_dir !== undefined) v.backup_extra_dir = String(s.backup_extra_dir);
    if (s.auto_lock_minutes !== undefined) v.auto_lock_minutes = Math.max(0, Number(s.auto_lock_minutes) || 0);
    store.config.set(v);
    svc().audit('update', 'settings');
    return true;
  }));

  ipcMain.handle('dialog:chooseDir', wrap(async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  }));

  // ---------------- backups
  ipcMain.handle('backup:list', wrap(() => { svc().require('admin'); return store.backups.list(); }));
  ipcMain.handle('backup:now', wrap(() => {
    svc().require('admin');
    const r = store.backups.create();
    svc().audit('backup', 'database', null, r && r.file);
    return r;
  }));
  ipcMain.handle('backup:openFolder', wrap(() => { svc().require('admin'); shell.openPath(BACKUP_DIR); return true; }));
  ipcMain.handle('backup:export', wrap(async () => {
    svc().require('admin');
    const r = await dialog.showSaveDialog(win, {
      defaultPath: `families-data-${new Date().toISOString().slice(0, 10)}.fdb`,
      filters: [{ name: 'Families Data backup', extensions: ['fdb'] }],
    });
    if (r.canceled || !r.filePath) return null;
    store.backups.exportTo(r.filePath);
    svc().audit('export', 'database', null, r.filePath);
    return r.filePath;
  }));
  ipcMain.handle('backup:import', wrap(async () => {
    svc().require('admin');
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Families Data backup', extensions: ['fdb', 'db', 'sqlite'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return store.restore(fs.readFileSync(r.filePaths[0]));
  }));
  ipcMain.handle('backup:restore', wrap(async name => {
    svc().require('admin');
    const b = store.backups.list().find(x => x.name === name);
    if (!b) { const e = new Error('not_found'); e.code = 'not_found'; throw e; }
    return store.restore(fs.readFileSync(b.path));
  }));

  // ---------------- ID card
  const notId = () => Object.assign(new Error('not_id_card'), { code: 'not_id_card' });
  ipcMain.handle('id:parseText', wrap(text => { svc(); const r = idcard.parseScannedText(String(text || '')); if (!r) throw notId(); return r; }));
  ipcMain.handle('id:parseBytes', wrap(bytes => { svc(); const r = idcard.parseBytes(bytes || []); if (!r) throw notId(); return r; }));
  ipcMain.handle('id:fromImage', wrap(async () => {
    svc().require('editor');
    let file = process.env.FD_TEST_IMAGE;
    if (!file) {
      const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    const img = imageRenderer(file);
    if (!img) throw Object.assign(new Error('invalid_image'), { code: 'invalid_image' });
    const res = await idcard.decodeImage(img.render, img.width);
    if (!res) throw Object.assign(new Error('barcode_not_found'), { code: 'barcode_not_found' });
    if (!res.fields) throw notId();
    return res.fields;
  }));

  // ---------------- excel
  const lang = () => (store.config.get('lang') === 'en' ? 'en' : 'ar');
  const xlsxFilter = [{ name: 'Excel', extensions: ['xlsx'] }];
  ipcMain.handle('excel:exportFamilies', wrap(async (ids, defaultName) => {
    svc().require('viewer');
    const r = await dialog.showSaveDialog(win, { defaultPath: (defaultName || 'families') + '.xlsx', filters: xlsxFilter });
    if (r.canceled || !r.filePath) return null;
    const res = excel.exportFamilies(svc(), ids, r.filePath, lang());
    svc().audit('export', 'families', null, `${res.families} -> ${r.filePath}`);
    return { file: r.filePath, ...res };
  }));
  ipcMain.handle('excel:exportTable', wrap(async (header, rows, defaultName) => {
    svc().require('viewer');
    const r = await dialog.showSaveDialog(win, { defaultPath: (defaultName || 'report') + '.xlsx', filters: xlsxFilter });
    if (r.canceled || !r.filePath) return null;
    excel.exportTable(rows, header, r.filePath, defaultName || 'report', lang() === 'ar');
    svc().audit('export', 'report', null, r.filePath);
    return { file: r.filePath };
  }));
  ipcMain.handle('excel:template', wrap(async () => {
    svc().require('viewer');
    const r = await dialog.showSaveDialog(win, { defaultPath: 'families-template.xlsx', filters: xlsxFilter });
    if (r.canceled || !r.filePath) return null;
    excel.exportTemplate(svc(), r.filePath, lang());
    return { file: r.filePath };
  }));
  ipcMain.handle('excel:import', wrap(async () => {
    svc().require('editor');
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xls', 'csv'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    store.backups.create(); // safety copy before bulk changes
    const res = excel.importFamilies(svc(), r.filePaths[0]);
    svc().audit('import', 'families', null, JSON.stringify({ created: res.created, updated: res.updated }));
    return res;
  }));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  // If the program is started again while it is already running, show the existing window
  // (and recreate it if it was lost), instead of silently doing nothing.
  app.on('second-instance', () => {
    log('second-instance');
    if (!win || win.isDestroyed()) { if (store) createWindow(); return; }
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(() => {
    log('ready', { dataRoot });
    try {
      store = new Store({ dbFile: DB_FILE, backupDir: BACKUP_DIR, configFile: CONFIG_FILE });
    } catch (e) {
      log('cannot open data folder', e);
      dialog.showErrorBox('Families Data', `تعذّر فتح مجلد البيانات / Cannot open the data folder:\n${dataRoot}\n\n${e.message}`);
      app.exit(1);
      return;
    }
    // the encrypted file can be copied without logging in
    try { store.backups.runDaily(); } catch (e) { console.error('backup failed', e); }
    registerIpc();
    createWindow();
    // laptop may stay on for days: check every hour whether today's backup exists
    backupTimer = setInterval(() => { try { store.backups.runDaily(); } catch (e) { console.error(e); } }, 60 * 60 * 1000);
  });

  app.on('window-all-closed', () => {
    log('quit');
    if (backupTimer) clearInterval(backupTimer);
    try { if (store) store.logout(); } catch (_) { /* ignore */ }
    app.quit();
  });
}
