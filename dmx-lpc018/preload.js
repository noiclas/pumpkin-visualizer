const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dmxBridge', {
  isDesktop: true,
  getStatus: () => ipcRenderer.invoke('dmx:status'),
  scanPorts: () => ipcRenderer.invoke('dmx:scan'),
  configure: cfg => ipcRenderer.invoke('dmx:configure', cfg),
  sendFrame: bytes => ipcRenderer.send('dmx:frame', bytes),
  blackout: () => ipcRenderer.invoke('dmx:blackout'),
  loadRigConfig: () => ipcRenderer.sendSync('rig:load'),
  saveRigConfig: cfg => ipcRenderer.send('rig:save', JSON.stringify(cfg)),
  rigConfigPath: () => ipcRenderer.sendSync('rig:path'),
  onStatus: cb => {
    const handler = (_e, st) => cb(st);
    ipcRenderer.on('dmx:status-update', handler);
    return () => ipcRenderer.removeListener('dmx:status-update', handler);
  },
});
