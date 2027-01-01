// The only bridge between the game page and the desktop window.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fidaiDesktop', {
  toggleFullscreen: () => ipcRenderer.send('toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('is-fullscreen'),
  onFullscreen: (fn) => {
    ipcRenderer.on('fullscreen', (_e, on) => fn(Boolean(on)));
  },
  /** `save` runs before the window closes. */
  onClosing: (save) => {
    ipcRenderer.on('closing', () => {
      const done = () => ipcRenderer.send('saved');
      Promise.resolve(save()).then(done, done);
    });
  },
  quit: () => ipcRenderer.send('quit'),
});
