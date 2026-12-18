// Built-in zero-dependency IMAP over TLS scraper for Visualizer 8 (Email Party).
// Polls INBOX for emails whose subject is "." (text allowed), permanently saves every
// attached/inline image into a Saved Library, and keeps the live incoming spawn queue
// separate so opening Mode 8 never replays a backlog queue of past emails.
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

function decodeMimeWords(str) {
  if (!str) return '';
  return str.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_, charset, enc, text) => {
    try {
      if (enc.toUpperCase() === 'B') return Buffer.from(text, 'base64').toString('utf8');
      const qp = text.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (__, h) => String.fromCharCode(parseInt(h, 16)));
      return Buffer.from(qp, 'binary').toString('utf8');
    } catch { return text; }
  });
}

function decodeQuotedPrintable(str) {
  const cleaned = str.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(cleaned.slice(i + 1, i + 3))) {
      bytes.push(parseInt(cleaned.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(cleaned.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function decodePartBuffer(bodyBuf, cte) {
  const enc = (cte || '').toLowerCase();
  if (enc.includes('base64')) {
    return Buffer.from(bodyBuf.toString('latin1').replace(/\s+/g, ''), 'base64');
  }
  if (enc.includes('quoted-printable')) {
    return decodeQuotedPrintable(bodyBuf.toString('latin1'));
  }
  return bodyBuf;
}

function parseHeaders(headerStr) {
  const unfolded = headerStr.replace(/\r?\n[ \t]+/g, ' ');
  const headers = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx > 0) headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  return headers;
}

function extractFilenameExt(ct, cd) {
  const combined = `${ct || ''}; ${cd || ''}`;
  const m = combined.match(/(?:filename|name)\*?=(?:"([^"]+)"|([^;\r\n]+))/i);
  if (!m) return '';
  const raw = decodeMimeWords((m[1] || m[2] || '').trim().replace(/^UTF-8''/i, ''));
  return path.extname(raw).toLowerCase();
}

function inspectMimeMessage(rawBuf, acc = { imgs: [], plainText: '', htmlText: '' }) {
  const rawStr = rawBuf.toString('latin1');
  const sepMatch = rawStr.match(/\r?\n\r?\n/);
  if (!sepMatch) return acc;
  const headerPart = rawStr.slice(0, sepMatch.index);
  const bodyOffset = sepMatch.index + sepMatch[0].length;
  const bodyBuf = rawBuf.slice(bodyOffset);
  const headers = parseHeaders(headerPart);
  const ct = headers['content-type'] || 'text/plain';
  const cd = headers['content-disposition'] || '';
  const ctLower = ct.toLowerCase();
  const cte = headers['content-transfer-encoding'] || '';

  if (ctLower.startsWith('multipart/')) {
    const bMatch = ct.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!bMatch) return acc;
    const boundary = '--' + (bMatch[1] || bMatch[2]);
    const bodyLatin = bodyBuf.toString('latin1');
    const parts = bodyLatin.split(boundary);
    for (let i = 1; i < parts.length; i++) {
      let p = parts[i];
      if (p.startsWith('--')) break;
      p = p.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
      if (p.length > 0) inspectMimeMessage(Buffer.from(p, 'latin1'), acc);
    }
    return acc;
  }

  const extMap = {
    jpeg: '.jpg', jpg: '.jpg', png: '.png', gif: '.gif',
    webp: '.webp', bmp: '.bmp', heic: '.heic', heif: '.heif',
  };
  const fileExt = extractFilenameExt(ct, cd);
  const isOctetImage = ctLower.startsWith('application/octet-stream') &&
    ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.heif'].includes(fileExt);

  if (ctLower.startsWith('image/') || isOctetImage) {
    const sub = ctLower.startsWith('image/') ? (ctLower.split(';')[0].split('/')[1]?.trim() || 'png') : '';
    const ext = extMap[sub] || fileExt || '.png';
    const imgBuf = decodePartBuffer(bodyBuf, cte);
    if (imgBuf && imgBuf.length > 512) acc.imgs.push({ buf: imgBuf, ext });
  }
  return acc;
}

function imapQuote(s) {
  return '"' + String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function fetchImapSingleImageEmails({ host, port = 993, user, pass, seenUids = new Set() }) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: true });
    let buf = Buffer.alloc(0);
    let waiter = null;
    let closed = false;
    const timer = setTimeout(() => {
      if (!closed) { closed = true; socket.destroy(); reject(new Error('IMAP timeout')); }
    }, 30000);

    const checkBuf = () => {
      if (!waiter) return;
      if (waiter.greeting) {
        const s = buf.toString('latin1');
        const idx = s.indexOf('\r\n');
        if (idx !== -1) {
          const line = s.slice(0, idx);
          buf = buf.slice(idx + 2);
          const w = waiter; waiter = null;
          w.resolve(Buffer.from(line, 'latin1'));
        }
        return;
      }
      const tailOffset = Math.max(0, buf.length - 1024);
      const tailStr = buf.slice(tailOffset).toString('latin1');
      const re = new RegExp(`(?:^|\\r\\n)${waiter.tag} (OK|NO|BAD) [^\\r\\n]*\\r\\n`);
      const m = re.exec(tailStr);
      if (m) {
        const endIdx = tailOffset + m.index + m[0].length;
        const chunk = buf.slice(0, endIdx);
        buf = buf.slice(endIdx);
        const status = m[1];
        const w = waiter; waiter = null;
        if (status === 'OK') w.resolve(chunk);
        else w.reject(new Error(`IMAP ${m[0].trim()}`));
      }
    };

    socket.on('data', d => { buf = Buffer.concat([buf, d]); checkBuf(); });
    socket.on('error', err => { clearTimeout(timer); closed = true; if (waiter) waiter.reject(err); else reject(err); });
    socket.on('close', () => { clearTimeout(timer); closed = true; if (waiter) waiter.reject(new Error('Connection closed')); });

    const waitGreeting = () => new Promise((res, rej) => { waiter = { greeting: true, resolve: res, reject: rej }; checkBuf(); });
    let seq = 1;
    const sendCmd = (cmd) => new Promise((res, rej) => {
      const tag = 'A' + (seq++);
      waiter = { tag, resolve: res, reject: rej };
      socket.write(`${tag} ${cmd}\r\n`);
      checkBuf();
    });

    (async () => {
      try {
        await waitGreeting();
        await sendCmd(`LOGIN ${imapQuote(user)} ${imapQuote(pass)}`);
        await sendCmd('SELECT INBOX');
        const searchRes = (await sendCmd('UID SEARCH ALL')).toString('latin1');
        const unseenUids = [];
        for (const line of searchRes.split(/\r?\n/)) {
          if (line.startsWith('* SEARCH')) {
            for (const tok of line.slice(8).trim().split(/\s+/)) {
              if (/^\d+$/.test(tok) && !seenUids.has(tok)) unseenUids.push(tok);
            }
          }
        }
        const skippedOldUids = unseenUids.length > 35 ? unseenUids.slice(0, -35) : [];
        const toInspect = unseenUids.slice(-35);
        const checkedUids = [...skippedOldUids];
        const matched = [];

        for (const uid of toInspect) {
          const fetchBuf = await sendCmd(`UID FETCH ${uid} (BODY.PEEK[])`);
          checkedUids.push(uid);
          const headProbe = fetchBuf.slice(0, Math.min(fetchBuf.length, 512)).toString('latin1');
          const litMatch = headProbe.match(/\{(\d+)\}\r\n/);
          if (!litMatch) continue;
          const byteLen = parseInt(litMatch[1], 10);
          const start = litMatch.index + litMatch[0].length;
          const msgBuf = fetchBuf.slice(start, start + byteLen);

          const hEnd = msgBuf.toString('latin1').indexOf('\r\n\r\n');
          const hdrs = hEnd > 0 ? parseHeaders(msgBuf.slice(0, hEnd).toString('latin1')) : {};
          const subj = decodeMimeWords(hdrs['subject'] || '').trim();
          if (subj !== '.') continue;
          const rawFrom = decodeMimeWords(hdrs['from'] || '');
          const cleanFrom = rawFrom.replace(/<[^>]*>/g, '').replace(/\S+@\S+/g, '').replace(/^["'\s]+|["'\s]+$/g, '') || 'Guest';

          const parsed = inspectMimeMessage(msgBuf);
          if (parsed.imgs.length > 0) {
            matched.push({ uid, from: cleanFrom, imgs: parsed.imgs });
          }
        }
        try { await sendCmd('LOGOUT'); } catch {}
        clearTimeout(timer);
        socket.end();
        resolve({ matched, checkedUids, totalUnseen: unseenUids.length });
      } catch (err) {
        clearTimeout(timer);
        try { socket.destroy(); } catch {}
        reject(err);
      }
    })();
  });
}

function writePartyImage(inboxDir, baseId, img) {
  let ext = img.ext || '.png';
  let file = `${baseId}${ext}`;
  let fullPath = path.join(inboxDir, file);
  fs.writeFileSync(fullPath, img.buf);
  if ((ext === '.heic' || ext === '.heif') && process.platform === 'darwin') {
    const pngFile = `${baseId}.png`;
    const pngPath = path.join(inboxDir, pngFile);
    try {
      execFileSync('/usr/bin/sips', ['-s', 'format', 'png', fullPath, '--out', pngPath], { stdio: 'ignore' });
      try { fs.unlinkSync(fullPath); } catch {}
      return pngFile;
    } catch {}
  }
  return file;
}

function createPartyScraper({ inboxDir, seedDirs = [], useFileUrls = false, stateFile, configFile }) {
  if (!fs.existsSync(inboxDir)) fs.mkdirSync(inboxDir, { recursive: true });
  for (const sDir of seedDirs) {
    try {
      if (!sDir || !fs.existsSync(sDir)) continue;
      for (const f of fs.readdirSync(sDir)) {
        if (f.startsWith('.')) continue;
        const dst = path.join(inboxDir, f);
        if (!fs.existsSync(dst)) fs.copyFileSync(path.join(sDir, f), dst);
      }
    } catch {}
  }

  const loadJson = (p, fallback) => {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
  };
  const saveJson = (p, obj) => {
    try {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    } catch (e) { console.error('party save error:', e); }
  };

  // State schema:
  // - library: permanent saved archive of every emailed/local image [{ id, file, from, ts }]
  // - seenUids: IMAP UIDs already processed so past emails never replay into the live queue
  // - deletedFiles: filenames explicitly deleted from the Saved Library by the user
  // - autoSpawn: whether newly arriving live emails auto-spawn or wait in the queue
  const FILTER_VERSION = 3;
  const rawLoaded = loadJson(stateFile, {});
  const state = Object.assign({
    library: [],
    members: [],
    seenUids: [],
    deletedFiles: [],
    ignoredFiles: [],
    autoSpawn: true,
    filterVersion: FILTER_VERSION,
  }, rawLoaded);

  // Migrate any legacy `members` entries into permanent `library` without losing metadata
  if (Array.isArray(state.members) && state.members.length > 0) {
    const libByFile = new Set((state.library || []).map(x => x.file));
    for (const m of state.members) {
      if (m && m.file && !libByFile.has(m.file)) {
        state.library.push({ id: m.id, file: m.file, from: m.from || 'Guest', ts: m.ts || Date.now() });
        libByFile.add(m.file);
      }
    }
  }
  state.library = (state.library || []).filter(m => m && m.file && fs.existsSync(path.join(inboxDir, m.file)));
  if (state.filterVersion !== FILTER_VERSION) {
    state.filterVersion = FILTER_VERSION;
  }

  // Live session queue starts EMPTY on app launch so opening Mode 8 never replays past emails!
  let pendingQueue = [];
  let initialBootPollDone = false;

  const localConfigFile = path.join(__dirname, '.party-imap.json');
  const normalizePass = (host, pw) => {
    const s = String(pw || '');
    return /gmail\.com$/i.test(String(host || '').trim()) ? s.replace(/\s+/g, '') : s;
  };
  const mtimeOf = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } };

  const getConfig = () => {
    const localNewer = mtimeOf(localConfigFile) >= mtimeOf(configFile);
    const a = localNewer ? loadJson(localConfigFile, {}) : loadJson(configFile, {});
    const b = localNewer ? loadJson(configFile, {}) : loadJson(localConfigFile, {});
    const host = (a.host || b.host || process.env.IMAP_HOST || 'imap.gmail.com').trim();
    const port = Number(a.port || b.port || process.env.IMAP_PORT || 993);
    const user = (a.user || b.user || process.env.IMAP_USER || '').trim();
    const rawPass = a.pass || b.pass || process.env.IMAP_PASS || '';
    return { host, port, user, pass: normalizePass(host, rawPass) };
  };

  let status = 'idle';
  let lastError = '';
  let polling = false;

  // Pick up all images in renderer/assets/party-inbox/ into the Saved Library.
  // Pre-existing files on disk at startup go straight into Saved Library without queueing;
  // brand-new files dropped into party-inbox/ while running also enter pendingQueue.
  const syncLocalDroppedFiles = (enqueueNew = false) => {
    const exts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
    const knownFiles = new Set(state.library.map(m => m.file));
    const deleted = new Set(state.deletedFiles || []);
    let changed = false;
    for (const f of fs.readdirSync(inboxDir).sort()) {
      if (f.startsWith('.') || !exts.has(path.extname(f).toLowerCase())) continue;
      if (knownFiles.has(f) || deleted.has(f)) continue;
      let statTs = Date.now();
      try { statTs = Math.round(fs.statSync(path.join(inboxDir, f)).mtimeMs); } catch {}
      const uidMatch = f.match(/^uid_(\d+)_(\d+)/);
      const id = uidMatch
        ? `uid_${uidMatch[1]}_${uidMatch[2]}`
        : ('local_' + crypto.createHash('md5').update(f).digest('hex').slice(0, 10));
      const entry = { id, file: f, from: uidMatch ? 'Saved Email' : 'Local Drop', ts: statTs };
      state.library.push(entry);
      knownFiles.add(f);
      if (enqueueNew) pendingQueue.push(entry);
      changed = true;
    }
    if (changed) {
      state.members = state.library;
      saveJson(stateFile, state);
    }
  };

  // Initial disk scan on startup: archive existing files into Saved Library without queueing them!
  syncLocalDroppedFiles(false);

  const formatItem = (m) => ({
    id: m.id,
    file: m.file,
    url: useFileUrls ? pathToFileURL(path.join(inboxDir, m.file)).href : ('assets/party-inbox/' + encodeURIComponent(m.file)),
    from: m.from || 'Guest',
    ts: m.ts || 0,
  });

  const pollOnce = async () => {
    syncLocalDroppedFiles(initialBootPollDone);
    const cfg = getConfig();
    if (!cfg.user || !cfg.pass) {
      initialBootPollDone = true;
      status = 'awaiting email credentials';
      return;
    }
    if (polling) return;
    polling = true;
    const isBootSync = !initialBootPollDone;
    try {
      const seenSet = new Set(state.seenUids.map(String));
      const { matched, checkedUids } = await fetchImapSingleImageEmails({
        host: cfg.host, port: cfg.port, user: cfg.user, pass: cfg.pass, seenUids: seenSet,
      });
      if (checkedUids.length > 0) {
        const existingIds = new Set(state.library.map(m => m.id));
        for (const u of checkedUids) seenSet.add(String(u));
        state.seenUids = [...seenSet];
        for (const em of matched) {
          em.imgs.forEach((im, idx) => {
            const id = `uid_${em.uid}_${idx}`;
            if (existingIds.has(id)) return;
            const file = writePartyImage(inboxDir, id, im);
            const entry = { id, file, from: em.from || 'Guest', ts: Date.now() };
            state.library.push(entry);
            existingIds.add(id);
            // Only enqueue emails that arrive LIVE after app launch!
            // Any historical emails discovered during initial boot sync are archived to Saved Library only.
            if (!isBootSync) {
              pendingQueue.push(entry);
            }
          });
        }
        state.members = state.library;
        saveJson(stateFile, state);
      }
      initialBootPollDone = true;
      status = 'connected · watching INBOX (subject ".")';
      lastError = '';
    } catch (e) {
      initialBootPollDone = true;
      status = 'IMAP error';
      lastError = e.message || String(e);
    } finally {
      polling = false;
    }
  };

  const timer = setInterval(pollOnce, 7000);
  setTimeout(pollOnce, 600);

  return {
    getState: () => {
      syncLocalDroppedFiles(initialBootPollDone);
      const cfg = getConfig();
      const sortedLib = [...state.library].sort((a, b) => (b.ts || 0) - (a.ts || 0));
      return {
        library: sortedLib.map(formatItem),
        queue: pendingQueue.map(formatItem),
        // Legacy field kept empty/queue-scoped so nothing replays old library items automatically
        members: sortedLib.map(formatItem),
        autoSpawn: state.autoSpawn !== false,
        status,
        lastError,
        configured: !!(cfg.user && cfg.pass),
        host: cfg.host,
        user: cfg.user,
      };
    },
    saveConfig: (cfg) => {
      const cur = Object.assign({}, loadJson(localConfigFile, {}), loadJson(configFile, {}));
      const host = (cfg.host ?? cur.host ?? 'imap.gmail.com').trim();
      const rawPass = cfg.pass !== undefined && cfg.pass !== '' ? cfg.pass : (cur.pass || '');
      const next = {
        host,
        port: Number(cfg.port || cur.port || 993),
        user: (cfg.user ?? cur.user ?? '').trim(),
        pass: normalizePass(host, rawPass),
      };
      saveJson(configFile, next);
      saveJson(localConfigFile, next);
      pollOnce();
      return { ok: true };
    },
    dequeue: (id) => {
      if (!id) pendingQueue.shift();
      else {
        const idx = pendingQueue.findIndex(x => x.id === id);
        if (idx !== -1) pendingQueue.splice(idx, 1);
      }
      return { queueCount: pendingQueue.length };
    },
    clearQueue: () => {
      const cleared = pendingQueue.length;
      pendingQueue = [];
      return { cleared, queueCount: 0 };
    },
    setAutoSpawn: (enabled) => {
      state.autoSpawn = !!enabled;
      saveJson(stateFile, state);
      return { autoSpawn: state.autoSpawn };
    },
    deleteSaved: (id) => {
      const idx = state.library.findIndex(m => m.id === id);
      if (idx === -1) return { removed: null, count: state.library.length };
      const [removed] = state.library.splice(idx, 1);
      pendingQueue = pendingQueue.filter(q => q.id !== id);
      state.deletedFiles = state.deletedFiles || [];
      if (removed.file && !state.deletedFiles.includes(removed.file)) {
        state.deletedFiles.push(removed.file);
      }
      try { fs.unlinkSync(path.join(inboxDir, removed.file)); } catch {}
      state.members = state.library;
      saveJson(stateFile, state);
      return { removed: removed.id, count: state.library.length };
    },
    // Arena-only operations: NEVER delete saved photos from disk!
    popLast: () => {
      if (pendingQueue.length > 0) pendingQueue.pop();
      return { ok: true, count: state.library.length, queueCount: pendingQueue.length };
    },
    wipeAll: () => {
      pendingQueue = [];
      return { ok: true, count: state.library.length, queueCount: 0 };
    },
    stop: () => clearInterval(timer),
  };
}

if (require.main === module && process.argv.includes('--test')) {
  const localCfg = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, '.party-imap.json'), 'utf8')); } catch { return {}; }
  })();
  const host = (localCfg.host || process.env.IMAP_HOST || 'imap.gmail.com').trim();
  const port = Number(localCfg.port || process.env.IMAP_PORT || 993);
  const user = (localCfg.user || process.env.IMAP_USER || '').trim();
  const rawPass = localCfg.pass || process.env.IMAP_PASS || '';
  const pass = /gmail\.com$/i.test(host) ? rawPass.replace(/\s+/g, '') : rawPass;
  if (!user || !pass) {
    console.error('Missing credentials in .party-imap.json or IMAP_USER / IMAP_PASS');
    process.exit(1);
  }
  fetchImapSingleImageEmails({ host, port, user, pass, seenUids: new Set() })
    .then(res => {
      const imgCount = res.matched.reduce((n, m) => n + m.imgs.length, 0);
      console.log(`IMAP connected OK (${user} @ ${host}:${port}) — inspected ${res.checkedUids.length} message(s), matched ${res.matched.length} email(s) with subject "." (${imgCount} image(s)).`);
    })
    .catch(err => {
      console.error('IMAP connection failed:', err.message || err);
      process.exit(1);
    });
}

module.exports = { createPartyScraper, fetchImapSingleImageEmails };
