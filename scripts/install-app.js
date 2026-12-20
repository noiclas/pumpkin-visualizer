#!/usr/bin/env node
// Builds a standalone macOS "Pumpkin Visualizer.app" bundle with a custom pumpkin.icns icon,
// ad-hoc signs it for Apple Silicon / Gatekeeper, installs it into /Applications (or ~/Applications),
// migrates local .party-imap.json & party-inbox photos into ~/Library/Application Support/pumpkin-visualizer,
// and pins "Pumpkin Visualizer.app" directly to the macOS Dock.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP_NAME = 'Pumpkin Visualizer';
const BUNDLE_ID = 'com.noiclas.pumpkin-visualizer';
const BUILD_ONLY = process.argv.includes('--build-only');
const NO_DOCK = process.argv.includes('--no-dock');

function run(bin, args, opts = {}) {
  return execFileSync(bin, args, { stdio: 'pipe', encoding: 'utf8', ...opts });
}

function resolveRealHome() {
  // Always resolve the real macOS user home (/Users/<user>) even if invoked from a sandboxed shell
  try {
    const u = os.userInfo();
    if (u && u.homedir && fs.existsSync(u.homedir)) return u.homedir;
  } catch {}
  const m = ROOT.match(/^(\/Users\/[^/]+)/);
  return m ? m[1] : os.homedir();
}

function buildIcns(srcPng, outIcns) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-icon-'));
  const sq512 = path.join(tmpDir, 'pumpkin-512.png');
  try {
    run('/usr/bin/sips', ['-s', 'format', 'png', '-s', 'dpiWidth', '72', '-s', 'dpiHeight', '72', '-z', '512', '512', srcPng, '--out', sq512]);
    run('/usr/bin/sips', ['-s', 'format', 'icns', sq512, '--out', outIcns]);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

function copyAppSource(srcRoot, dstAppDir) {
  fs.mkdirSync(dstAppDir, { recursive: true });
  fs.copyFileSync(path.join(srcRoot, 'package.json'), path.join(dstAppDir, 'package.json'));
  fs.copyFileSync(path.join(srcRoot, 'main.js'), path.join(dstAppDir, 'main.bundled.js'));
  fs.copyFileSync(path.join(srcRoot, 'preload.js'), path.join(dstAppDir, 'preload.js'));
  fs.copyFileSync(path.join(srcRoot, 'email-scraper.js'), path.join(dstAppDir, 'email-scraper.js'));
  // Live-link bootstrap: when the local repo exists on disk, run directly from it (with live hot-reload!)
  // so future edits in /Users/nic/pumpkin-visualizer auto-update the installed app immediately!
  const bootstrapMain = `'use strict';
const fs = require('fs');
const path = require('path');
const LIVE_ROOT = ${JSON.stringify(srcRoot)};
if (fs.existsSync(path.join(LIVE_ROOT, 'main.js')) && fs.existsSync(path.join(LIVE_ROOT, 'renderer', 'index.html'))) {
  process.env.PUMPKIN_VIZ_LIVE_ROOT = LIVE_ROOT;
  require(path.join(LIVE_ROOT, 'main.js'));
} else {
  require(path.join(__dirname, 'main.bundled.js'));
}
`;
  fs.writeFileSync(path.join(dstAppDir, 'main.js'), bootstrapMain, 'utf8');
  const copyTree = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
      if (ent.name === '.DS_Store') continue;
      const s = path.join(src, ent.name);
      const d = path.join(dst, ent.name);
      if (ent.isDirectory()) copyTree(s, d);
      else if (ent.isFile()) fs.copyFileSync(s, d);
    }
  };
  copyTree(path.join(srcRoot, 'renderer'), path.join(dstAppDir, 'renderer'));
}

function patchInfoPlist(plistPath) {
  const pb = (cmd) => {
    try { run('/usr/libexec/PlistBuddy', ['-c', cmd, plistPath]); return true; }
    catch { return false; }
  };
  const setOrAdd = (key, type, val) => {
    const escaped = String(val).replace(/"/g, '\\"');
    if (!pb(`Set :${key} "${escaped}"`)) pb(`Add :${key} ${type} "${escaped}"`);
  };
  pb('Delete :ElectronAsarIntegrity');
  setOrAdd('CFBundleName', 'string', APP_NAME);
  setOrAdd('CFBundleDisplayName', 'string', APP_NAME);
  setOrAdd('CFBundleIdentifier', 'string', BUNDLE_ID);
  setOrAdd('CFBundleIconFile', 'string', 'pumpkin.icns');
  setOrAdd('CFBundleShortVersionString', 'string', '1.0.0');
  setOrAdd('CFBundleVersion', 'string', '1.0.0');
  setOrAdd('LSApplicationCategoryType', 'string', 'public.app-category.music');
  setOrAdd('NSMicrophoneUsageDescription', 'string', 'Pumpkin Visualizer uses audio input (such as BlackHole 2ch or microphone) to drive live music visuals.');
  setOrAdd('NSAudioCaptureUsageDescription', 'string', 'Pumpkin Visualizer captures live audio input to drive music visuals.');
}

function buildMacApp() {
  const electronApp = path.join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app');
  if (!fs.existsSync(electronApp)) {
    throw new Error('Electron.app not found. Run `npm install` in ' + ROOT + ' first.');
  }
  const distDir = path.join(ROOT, 'dist');
  const stagedApp = path.join(distDir, `${APP_NAME}.app`);
  fs.mkdirSync(distDir, { recursive: true });
  if (fs.existsSync(stagedApp)) fs.rmSync(stagedApp, { recursive: true, force: true });

  console.log(`• Packaging ${APP_NAME}.app…`);
  run('/usr/bin/ditto', [electronApp, stagedApp]);

  const resDir = path.join(stagedApp, 'Contents', 'Resources');
  const defaultAsar = path.join(resDir, 'default_app.asar');
  if (fs.existsSync(defaultAsar)) fs.rmSync(defaultAsar, { force: true });

  // Build & embed custom Pumpkin macOS icon
  const pumpkinPng = path.join(ROOT, 'renderer', 'assets', 'pumpkin.png');
  const pumpkinIcns = path.join(resDir, 'pumpkin.icns');
  if (fs.existsSync(pumpkinPng)) {
    buildIcns(pumpkinPng, pumpkinIcns);
    try { fs.copyFileSync(pumpkinIcns, path.join(resDir, 'electron.icns')); } catch {}
  }

  // Copy visualizer source & bundled offline vendor libs into Contents/Resources/app
  copyAppSource(ROOT, path.join(resDir, 'app'));
  patchInfoPlist(path.join(stagedApp, 'Contents', 'Info.plist'));

  // Remove stale extended attributes and ad-hoc sign so Apple Silicon launches cleanly
  try { run('/usr/bin/xattr', ['-cr', stagedApp]); } catch {}
  run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', stagedApp]);
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', stagedApp]);
  console.log(`✓ Built & signed: ${stagedApp}`);
  return stagedApp;
}

function migrateUserData(realHome) {
  try {
    const userDataDir = path.join(realHome, 'Library', 'Application Support', 'pumpkin-visualizer');
    fs.mkdirSync(userDataDir, { recursive: true });

    // Seed IMAP config if present locally in repo
    const localImap = path.join(ROOT, '.party-imap.json');
    const dstImap = path.join(userDataDir, 'party-imap.json');
    if (fs.existsSync(localImap) && !fs.existsSync(dstImap)) {
      fs.copyFileSync(localImap, dstImap);
      console.log('✓ Migrated .party-imap.json credentials into Application Support');
    }

    // Seed saved party-inbox photos
    const localInbox = path.join(ROOT, 'renderer', 'assets', 'party-inbox');
    const dstInbox = path.join(userDataDir, 'party-inbox');
    if (fs.existsSync(localInbox)) {
      fs.mkdirSync(dstInbox, { recursive: true });
      for (const f of fs.readdirSync(localInbox)) {
        if (f.startsWith('.')) continue;
        const dst = path.join(dstInbox, f);
        if (!fs.existsSync(dst)) fs.copyFileSync(path.join(localInbox, f), dst);
      }
    }
  } catch (err) {
    if (err && err.code === 'EPERM') {
      console.log('• Skipped Application Support seed (sandboxed shell; main.js auto-seeds on launch).');
      return;
    }
    throw err;
  }
}

function installToApplications(stagedApp, realHome) {
  const candidates = [
    path.join('/Applications', `${APP_NAME}.app`),
    path.join(realHome, 'Applications', `${APP_NAME}.app`),
  ];
  let lastErr = null;
  for (const target of candidates) {
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
      run('/usr/bin/ditto', [stagedApp, target]);
      try { run('/usr/bin/xattr', ['-cr', target]); } catch {}
      console.log(`✓ Installed to: ${target}`);
      return target;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Could not copy app to /Applications or ~/Applications: ${lastErr && lastErr.message}`);
}

function addToMacDock(installedAppPath, realHome) {
  const dockPlist = path.join(realHome, 'Library', 'Preferences', 'com.apple.dock.plist');
  let current = '';
  try {
    current = run('/usr/bin/defaults', ['read', dockPlist, 'persistent-apps']);
  } catch {
    current = run('/usr/bin/defaults', ['read', 'com.apple.dock', 'persistent-apps']);
  }
  const encodedName = encodeURIComponent(`${APP_NAME}.app`);
  if (current.includes(`${APP_NAME}.app`) || current.includes(encodedName)) {
    console.log(`✓ ${APP_NAME} is already pinned in your macOS Dock.`);
  } else {
    const fileUrl = 'file://' + installedAppPath.split('/').map(encodeURIComponent).join('/').replace(/^%2F/, '/') + '/';
    const tileXml = `<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>${fileUrl}</string><key>_CFURLStringType</key><integer>15</integer></dict><key>file-label</key><string>${APP_NAME}</string></dict><key>tile-type</key><string>file-tile</string></dict>`;
    try {
      run('/usr/bin/defaults', ['write', dockPlist, 'persistent-apps', '-array-add', tileXml]);
    } catch {
      run('/usr/bin/defaults', ['write', 'com.apple.dock', 'persistent-apps', '-array-add', tileXml]);
    }
    console.log(`✓ Added ${APP_NAME} to your macOS Dock!`);
  }
  try { run('/usr/bin/killall', ['Dock']); } catch {}
}

function main() {
  if (process.platform !== 'darwin') {
    throw new Error('macOS app installer only runs on macOS (darwin).');
  }
  const stagedApp = buildMacApp();
  if (BUILD_ONLY) return;

  const realHome = resolveRealHome();
  const installedPath = installToApplications(stagedApp, realHome);
  migrateUserData(realHome);
  if (!NO_DOCK) addToMacDock(installedPath, realHome);
  console.log(`\n🎃 Done! Launch "${APP_NAME}" anytime from Applications, Spotlight, or your Dock.`);
}

main();
