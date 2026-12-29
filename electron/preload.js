const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('sonoraDesktop', {
  getSystemVolume: () => ipcRenderer.invoke('sonora:get-system-volume'),
  setSystemVolume: (volume) => ipcRenderer.invoke('sonora:set-system-volume', volume),
  onVolumeChanged: (handler) => {
    const listener = (_event, vol) => {
      if (typeof vol === 'number' && Number.isFinite(vol)) {
        handler(vol);
      }
    };
    ipcRenderer.on('sonora:volume-changed', listener);
    return () => {
      ipcRenderer.removeListener('sonora:volume-changed', listener);
    };
  },
  pickFolder: () => ipcRenderer.invoke('sonora:pick-folder'),
  restoreFolders: () => ipcRenderer.invoke('sonora:restore-folders'),
  clearFolders: () => ipcRenderer.invoke('sonora:clear-folders'),
  downloadAndInstallUpdate: (url, fileName) =>
    ipcRenderer.invoke('sonora:download-install-update', {url, fileName}),
  onUpdateDownloadProgress: (handler) => {
    const listener = (_event, data) => {
      if (data && typeof data.progress === 'number') {
        handler(data);
      }
    };
    ipcRenderer.on('sonora:update-download-progress', listener);
    return () => {
      ipcRenderer.removeListener('sonora:update-download-progress', listener);
    };
  },
});
