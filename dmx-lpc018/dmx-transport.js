// dmx-transport.js — USB-to-DMX auto-discovery, native 250k-baud serial manager, & Art-Net UDP output
const { spawn, execFileSync, execFile } = require('child_process');
const dgram = require('dgram');
const fs = require('fs');
const path = require('path');

const IGNORE_SERIAL_RE = /Bluetooth|wlan-debug|debug-console|nicbl|AirPods|iPhone|iPad/i;
const LIKELY_DMX_RE = /usbserial|wchusbserial|SLAB_USBtoUART|usbmodem|FTDI|DMX/i;

function ensureNativeBinary(baseDir) {
  const srcPath = path.join(baseDir, 'native', 'dmx_usb_sender.c');
  const binDir = path.join(baseDir, 'bin');
  const binPath = path.join(binDir, 'dmx_usb_sender');

  if (!fs.existsSync(binDir)) fs.mkdirSync(binDir, { recursive: true });
  let needBuild = !fs.existsSync(binPath);
  if (!needBuild && fs.existsSync(srcPath)) {
    try {
      needBuild = fs.statSync(srcPath).mtimeMs > fs.statSync(binPath).mtimeMs;
    } catch {}
  }
  if (needBuild && fs.existsSync(srcPath)) {
    execFileSync('/usr/bin/clang', ['-O2', '-Wall', '-Wextra', srcPath, '-o', binPath], {
      stdio: 'pipe',
    });
  }
  return binPath;
}

function scanSerialPortsAsync() {
  return new Promise(resolve => {
    let devFiles = [];
    try {
      devFiles = fs.readdirSync('/dev')
        .filter(f => f.startsWith('cu.'))
        .map(f => '/dev/' + f);
    } catch {
      return resolve([]);
    }

    const candidates = devFiles.filter(p => !IGNORE_SERIAL_RE.test(p));
    execFile('/usr/sbin/ioreg', ['-p', 'IOUSB', '-l', '-w', '0'], { timeout: 1200, maxBuffer: 2 * 1024 * 1024 }, (_err, stdout) => {
      const usbSummary = [];
      if (stdout) {
        if (/FT232|FTDI|0x0403|1027/i.test(stdout)) usbSummary.push('FTDI USB-RS485/DMX');
        if (/CH340|CH341|0x1a86|6790/i.test(stdout)) usbSummary.push('CH340 USB-DMX');
        if (/CP210|0x10c4|4292/i.test(stdout)) usbSummary.push('CP210x USB-DMX');
        if (/DMX USB PRO|ENTTEC/i.test(stdout)) usbSummary.push('ENTTEC USB-DMX');
      }
      const ports = candidates.map(devPath => {
        const isDmxLikely = LIKELY_DMX_RE.test(devPath);
        let label = path.basename(devPath);
        if (/wchusbserial/i.test(devPath)) label += ' (CH340 USB-DMX)';
        else if (/SLAB_USBtoUART/i.test(devPath)) label += ' (Silicon Labs CP210x)';
        else if (/usbserial/i.test(devPath)) {
          label += usbSummary.length ? ` (${usbSummary[0]})` : ' (FTDI / ENTTEC USB-DMX)';
        }
        return { path: devPath, label, likelyDmx: isDmxLikely };
      });
      ports.sort((a, b) => Number(b.likelyDmx) - Number(a.likelyDmx) || a.path.localeCompare(b.path));
      resolve(ports);
    });
  });
}

function createArtNetPacket(universe512, netUniv = 0, seq = 0) {
  const pkt = Buffer.alloc(18 + 512);
  pkt.write('Art-Net\0', 0, 8, 'ascii');
  pkt.writeUInt16LE(0x5000, 8);       // OpDmx
  pkt.writeUInt16BE(14, 10);          // Protocol version 14
  pkt[12] = seq & 0xff;               // Sequence
  pkt[13] = 0;                        // Physical
  pkt.writeUInt16LE(netUniv & 0x7fff, 14);
  pkt.writeUInt16BE(512, 16);         // Length 512
  Buffer.from(universe512.buffer, universe512.byteOffset, 512).copy(pkt, 18);
  return pkt;
}

function createDmxTransport({ baseDir, onStatus }) {
  let binPath = null;
  let compileError = null;
  try {
    binPath = ensureNativeBinary(baseDir);
  } catch (err) {
    compileError = String(err.message || err);
  }

  const state = {
    ports: [],
    selectedPort: 'auto',
    activePort: null,
    protocol: 'opendmx',      // 'opendmx' | 'opendmx-rts-high' | 'enttec-pro' | 'artnet' | 'virtual'
    artnetHost: '127.0.0.1',
    artnetPort: 6454,
    artnetUniverse: 0,
    connected: false,
    autoConnect: true,
    framesSent: 0,
    lastError: compileError,
    nativeReady: !!binPath,
  };

  let proc = null;
  let udpSock = null;
  let artSeq = 1;
  let latestUniverse = new Uint8Array(512);
  let scanTimer = null;
  let closing = false;

  function emitStatus() {
    if (onStatus) onStatus({ ...state });
  }

  function stopProcess() {
    if (proc) {
      const p = proc;
      proc = null;
      try { p.stdin.end(); } catch {}
      setTimeout(() => { try { p.kill('SIGTERM'); } catch {} }, 80);
    }
    state.connected = false;
    state.activePort = null;
  }

  function startProcess(portPath) {
    stopProcess();
    if (!binPath || !portPath || state.protocol === 'virtual' || state.protocol === 'artnet') {
      emitStatus();
      return;
    }
    const args = [portPath];
    if (state.protocol === 'enttec-pro') {
      args.push('enttec-pro');
    } else {
      args.push('opendmx');
      if (state.protocol === 'opendmx-rts-high') args.push('--rts-high');
    }

    try {
      const child = spawn(binPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      proc = child;
      state.activePort = portPath;
      state.lastError = null;

      child.stdout.on('data', chunk => {
        const s = chunk.toString('utf8');
        if (s.includes('READY')) {
          state.connected = true;
          state.lastError = null;
          try { child.stdin.write(Buffer.from(latestUniverse)); } catch {}
          emitStatus();
        }
      });
      child.stderr.on('data', chunk => {
        const msg = chunk.toString('utf8').trim();
        if (msg) {
          state.lastError = msg;
          emitStatus();
        }
      });
      child.on('exit', () => {
        if (proc === child) {
          proc = null;
          state.connected = false;
          state.activePort = null;
          emitStatus();
        }
      });
      child.stdin.on('error', () => {});
    } catch (err) {
      state.lastError = String(err.message || err);
      state.connected = false;
      state.activePort = null;
      emitStatus();
    }
  }

  async function refreshPorts() {
    if (closing) return state.ports;
    const ports = await scanSerialPortsAsync();
    state.ports = ports;

    if (state.protocol === 'virtual' || state.protocol === 'artnet') {
      if (proc) stopProcess();
      state.connected = (state.protocol === 'artnet');
      emitStatus();
      return ports;
    }

    // Disconnect if active port was unplugged
    if (state.activePort && !ports.some(p => p.path === state.activePort)) {
      stopProcess();
    }

    // Auto-connect when USB-DMX cable appears
    if (!proc && state.autoConnect) {
      let target = null;
      if (state.selectedPort && state.selectedPort !== 'auto') {
        target = ports.find(p => p.path === state.selectedPort)?.path || null;
      } else {
        target = (ports.find(p => p.likelyDmx) || ports[0])?.path || null;
      }
      if (target) startProcess(target);
    }
    emitStatus();
    return ports;
  }

  function configure(opts = {}) {
    let reconnectNeeded = false;
    if (opts.protocol && opts.protocol !== state.protocol) {
      state.protocol = opts.protocol;
      reconnectNeeded = true;
    }
    if (opts.selectedPort !== undefined && opts.selectedPort !== state.selectedPort) {
      state.selectedPort = opts.selectedPort;
      reconnectNeeded = true;
    }
    if (opts.autoConnect !== undefined) {
      state.autoConnect = !!opts.autoConnect;
      reconnectNeeded = true;
    }
    if (opts.artnetHost) state.artnetHost = String(opts.artnetHost).trim() || '127.0.0.1';
    if (opts.artnetPort !== undefined) state.artnetPort = Math.max(1, Math.min(65535, Number(opts.artnetPort) || 6454));
    if (opts.artnetUniverse !== undefined) state.artnetUniverse = Math.max(0, Math.min(32767, Number(opts.artnetUniverse) || 0));

    if (state.protocol === 'artnet') {
      stopProcess();
      if (!udpSock) udpSock = dgram.createSocket('udp4');
      state.connected = true;
      state.lastError = null;
      emitStatus();
      return { ...state };
    }
    if (state.protocol === 'virtual') {
      stopProcess();
      state.lastError = null;
      emitStatus();
      return { ...state };
    }
    if (reconnectNeeded) {
      stopProcess();
      refreshPorts();
    } else {
      emitStatus();
    }
    return { ...state };
  }

  function sendUniverse(bytes) {
    if (!bytes || bytes.length < 512) return false;
    latestUniverse.set(bytes.subarray ? bytes.subarray(0, 512) : bytes.slice(0, 512));

    if (state.protocol === 'artnet') {
      if (!udpSock) udpSock = dgram.createSocket('udp4');
      artSeq = (artSeq % 255) + 1;
      const pkt = createArtNetPacket(latestUniverse, state.artnetUniverse, artSeq);
      udpSock.send(pkt, state.artnetPort, state.artnetHost, err => {
        if (err) state.lastError = err.message;
      });
      state.framesSent++;
      return true;
    }

    if (proc && state.connected && proc.stdin.writable) {
      try {
        proc.stdin.write(Buffer.from(latestUniverse));
        state.framesSent++;
        return true;
      } catch (err) {
        state.lastError = err.message;
      }
    }
    return false;
  }

  function blackout() {
    latestUniverse.fill(0);
    sendUniverse(latestUniverse);
  }

  function shutdown() {
    closing = true;
    clearInterval(scanTimer);
    blackout();
    stopProcess();
    if (udpSock) {
      try { udpSock.close(); } catch {}
      udpSock = null;
    }
  }

  refreshPorts();
  scanTimer = setInterval(refreshPorts, 1600);

  return {
    getState: () => ({ ...state }),
    refreshPorts,
    configure,
    sendUniverse,
    blackout,
    shutdown,
  };
}

module.exports = { createDmxTransport, ensureNativeBinary };
