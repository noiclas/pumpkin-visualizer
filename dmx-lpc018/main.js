// Standalone Electron host for BETOPPER LPC018 x4 DMX512 Calibration & Visualizer Studio
// Kept 100% separate from Pumpkin Visualizer until ready to merge.
const { app, BrowserWindow, ipcMain, session, systemPreferences } = require('electron');
const fs = require('fs');
const path = require('path');
const { createDmxTransport } = require('./dmx-transport');

const SELFTEST = !!process.env.DMX_SELFTEST;
let mainWindow = null;
let dmx = null;

const rigConfigFile = () => path.join(app.getPath('userData'), 'lpc018-rig.json');

ipcMain.on('rig:load', e => {
  try { e.returnValue = JSON.parse(fs.readFileSync(rigConfigFile(), 'utf8')); }
  catch { e.returnValue = null; }
});
ipcMain.on('rig:save', (_e, json) => {
  try {
    JSON.parse(json);
    const tmp = rigConfigFile() + '.tmp';
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, rigConfigFile());
  } catch (err) {
    console.error('Failed saving rig config:', err);
  }
});
ipcMain.on('rig:path', e => { e.returnValue = rigConfigFile(); });

ipcMain.handle('dmx:status', () => dmx ? dmx.getState() : null);
ipcMain.handle('dmx:scan', async () => {
  if (!dmx) return null;
  await dmx.refreshPorts();
  return dmx.getState();
});
ipcMain.handle('dmx:configure', (_e, cfg) => dmx ? dmx.configure(cfg || {}) : null);
ipcMain.handle('dmx:blackout', () => {
  if (dmx) dmx.blackout();
  return dmx ? dmx.getState() : null;
});
ipcMain.on('dmx:frame', (_e, bytes) => {
  if (dmx && bytes) dmx.sendUniverse(bytes);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 740,
    backgroundColor: '#07090e',
    title: 'BETOPPER LPC018 ×4 — DMX512 Calibration & Visualizer Studio',
    show: !SELFTEST,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  mainWindow = win;
  win.removeMenu?.();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (!SELFTEST) {
    let reloadTimer = null;
    try {
      const watcher = fs.watch(path.join(__dirname, 'renderer'), { recursive: true }, (_evt, fn) => {
        if (!fn || !/\.(html|js|css)$/i.test(fn)) return;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
          if (!win.isDestroyed()) win.webContents.reloadIgnoringCache();
        }, 160);
      });
      win.on('closed', () => { clearTimeout(reloadTimer); watcher.close(); });
    } catch {}
  }

  if (SELFTEST) {
    win.webContents.once('did-finish-load', async () => {
      try {
        const res = await win.webContents.executeJavaScript(`(async () => {
          await startDemo(128);
          await new Promise(r => setTimeout(r, 1400));
          const snap = {
            nativeReady: STATE.dmxStatus?.nativeReady,
            fixtureCount: ENGINE.rig.fixtures.length,
            addresses: ENGINE.rig.fixtures.map(f => f.address),
            chMode: ENGINE.rig.chMode,
            demoBeats: F.beatCount,
            ch1_14: Array.from(ENGINE.universe.slice(0, 14)),
          };
          setTab('cal');
          setCalStep(3);
          ENGINE.step({ F, X }, 0.016, performance.now() / 1000);
          snap.calStep3_ch1_14 = Array.from(ENGINE.universe.slice(0, 14));
          return snap;
        })()`);
        console.log('DMX_SELFTEST_OK', JSON.stringify(res));
      } catch (err) {
        console.error('DMX_SELFTEST_FAIL', err);
        process.exitCode = 1;
      }
      if (dmx) dmx.shutdown();
      app.quit();
    });
  }
}

app.whenReady().then(async () => {
  dmx = createDmxTransport({
    baseDir: __dirname,
    onStatus: st => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('dmx:status-update', st);
      }
    },
  });

  const allow = p => p === 'media' || p === 'audioCapture';
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allow(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allow(perm));
  if (process.platform === 'darwin' && !SELFTEST) {
    try { await systemPreferences.askForMediaAccess('microphone'); } catch {}
  }

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (dmx) dmx.shutdown();
});
app.on('window-all-closed', () => {
  if (dmx) dmx.shutdown();
  app.quit();
});
