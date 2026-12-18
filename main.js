// Electron main process: one window running renderer/index.html, audio-input permission,
// and persistent userData storage so both `npm start` and installed `Pumpkin Visualizer.app`
// share settings, custom faces, and saved Email Party photos cleanly.
const { app, BrowserWindow, ipcMain, session, systemPreferences, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const IS_INSTALLED_APP = /\.app\/Contents\/Resources\/app/i.test(__dirname);
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

ipcMain.on('settings:load', e => {
  try { e.returnValue = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); }
  catch { e.returnValue = null; }
});
ipcMain.on('settings:save', (e, json) => {
  try {
    JSON.parse(json);
    const tmp = settingsFile() + '.tmp';
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, settingsFile());
  } catch (err) { console.error('settings not saved:', err); }
});
ipcMain.on('settings:path', e => { e.returnValue = settingsFile(); });
ipcMain.on('settings:reveal', () => shell.showItemInFolder(settingsFile()));

const bundledFacesDir = () => path.join(__dirname, 'renderer', 'assets', 'faces');
const userFacesDir = () => path.join(app.getPath('userData'), 'faces');
ipcMain.on('faces:list', e => {
  try {
    const exts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
    const seen = new Set();
    const out = [];
    for (const [dir, asFileUrl] of [[bundledFacesDir(), false], [userFacesDir(), true]]) {
      if (!asFileUrl && !IS_INSTALLED_APP && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (asFileUrl && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir).sort()) {
        if (f.startsWith('.') || !exts.has(path.extname(f).toLowerCase()) || seen.has(f)) continue;
        seen.add(f);
        out.push(asFileUrl ? pathToFileURL(path.join(dir, f)).href : ('assets/faces/' + encodeURIComponent(f)));
      }
    }
    e.returnValue = out;
  } catch { e.returnValue = []; }
});

const { createPartyScraper } = require('./email-scraper');
let partyScraper = null;
function ensurePartyScraper() {
  if (!partyScraper) {
    // Store live/saved party photos in userData/party-inbox when installed in /Applications
    // so signed .app bundles are never mutated at runtime, while syncing any seed photos!
    const userInbox = path.join(app.getPath('userData'), 'party-inbox');
    const bundledInbox = path.join(__dirname, 'renderer', 'assets', 'party-inbox');
    const activeInbox = IS_INSTALLED_APP ? userInbox : bundledInbox;
    const seedDirs = IS_INSTALLED_APP ? [bundledInbox] : [userInbox];
    partyScraper = createPartyScraper({
      inboxDir: activeInbox,
      seedDirs,
      useFileUrls: IS_INSTALLED_APP,
      stateFile: path.join(app.getPath('userData'), 'party-state.json'),
      configFile: path.join(app.getPath('userData'), 'party-imap.json'),
    });
  }
  return partyScraper;
}
ipcMain.handle('party:state', () => ensurePartyScraper().getState());
ipcMain.handle('party:config', (_, cfg) => ensurePartyScraper().saveConfig(cfg || {}));
ipcMain.handle('party:dequeue', (_, id) => ensurePartyScraper().dequeue(id));
ipcMain.handle('party:clearQueue', () => ensurePartyScraper().clearQueue());
ipcMain.handle('party:setAutoSpawn', (_, flag) => ensurePartyScraper().setAutoSpawn(flag));
ipcMain.handle('party:deleteSaved', (_, id) => ensurePartyScraper().deleteSaved(id));
ipcMain.handle('party:pop', () => ensurePartyScraper().popLast());
ipcMain.handle('party:wipe', () => ensurePartyScraper().wipeAll());

const SELFTEST = !!process.env.VIZ_SELFTEST;

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, backgroundColor: '#000000', title: 'Pumpkin Visualizer', show: !SELFTEST,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false,
                      backgroundThrottling: false },
  });
  win.removeMenu?.();
  win.webContents.session.clearCache().catch(() => {});
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (!SELFTEST && !IS_INSTALLED_APP) {
    let reloadTimer = null;
    try {
      const watcher = fs.watch(path.join(__dirname, 'renderer'), { recursive: true }, (_evt, filename) => {
        if (!filename || /party-inbox/i.test(filename) || !/\.(html|js|css)$/i.test(filename)) return;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
          if (!win.isDestroyed()) win.webContents.reloadIgnoringCache();
        }, 180);
      });
      win.on('closed', () => { clearTimeout(reloadTimer); watcher.close(); });
    } catch {}
  }
  if (SELFTEST) win.webContents.once('did-finish-load', () => runSelfTest(win));
}

async function runSelfTest(win) {
  const js = `(async () => {
    const out = {};
    await startDemo(); hideUI();
    await new Promise(r => setTimeout(r, 12000));
    out.bpm = CLK.bpm && +CLK.bpm.toFixed(1); out.synced = F.synced; out.beats = F.beatCount;
    try { await initHeadbang(); out.three = HB.ready && !HB.failed; } catch (e) { out.three = String(e); }
    try { await initMilkdrop(); out.milkdrop = MD.names.length; } catch (e) { out.milkdrop = String(e); }
    BEATP.gap = 0.21; saveSettings(); await new Promise(r => setTimeout(r, 500));
    out.saved = (window.vizApp.loadSettings() || {}).beat?.gap === 0.21;
    out.settingsPath = window.vizApp.settingsPath();
    return out;
  })()`;
  try { console.log('SELFTEST', JSON.stringify(await win.webContents.executeJavaScript(js))); }
  catch (e) { console.log('SELFTEST FAILED', e); }
  try { fs.unlinkSync(settingsFile()); } catch {}
  app.quit();
}

app.whenReady().then(async () => {
  const allow = p => p === 'media' || p === 'audioCapture';
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(allow(permission)));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allow(permission));
  if (process.platform === 'darwin' && !SELFTEST) {
    try { await systemPreferences.askForMediaAccess('microphone'); } catch {}
  }
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
