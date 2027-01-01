// The desktop version: the built game (dist/) in its own window.
// Options: --windowed starts in a window; --test opens the game with its test hooks.
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, app, ipcMain, protocol, session } from 'electron';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(here, '../dist');
const HOME = 'fidai://game/';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};
// the game loads nothing from outside; three.js unpacks model textures through blob: addresses
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'";

// a real origin of its own, so saves (IndexedDB) and settings stay put from one version to the next
protocol.registerSchemesAsPrivileged([{ scheme: 'fidai', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
// laptops with two graphics chips: take the fast one
app.commandLine.appendSwitch('force_high_performance_gpu');

/** @type {BrowserWindow | null} */
let win = null;

const prefsFile = () => path.join(app.getPath('userData'), 'window.json');
function readPrefs() {
  try {
    const p = JSON.parse(readFileSync(prefsFile(), 'utf8'));
    return { fullscreen: p.fullscreen !== false };
  } catch {
    return { fullscreen: true };
  }
}

async function serve(request) {
  const url = new URL(request.url);
  const file = path.resolve(DIST, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`);
  if (url.host !== 'game' || !file.startsWith(DIST + path.sep)) return new Response(null, { status: 403 });
  try {
    const body = await readFile(file);
    return new Response(body, { headers: { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-security-policy': CSP } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function open() {
  const fullscreen = !process.argv.includes('--windowed') && readPrefs().fullscreen;
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 960,
    minHeight: 540,
    useContentSize: true,
    fullscreen,
    backgroundColor: '#0f1220',
    show: false,
    icon: path.join(here, 'icon.png'),
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win?.show());
  const tell = () => {
    if (!win || win.isDestroyed()) return;
    const on = win.isFullScreen();
    win.webContents.send('fullscreen', on);
    try {
      writeFileSync(prefsFile(), JSON.stringify({ fullscreen: on }));
    } catch {
      // not remembered
    }
  };
  win.on('enter-full-screen', tell);
  win.on('leave-full-screen', tell);
  // closing waits for the game to save, but never on a game that hangs
  let leaving = false;
  win.on('close', (e) => {
    e.preventDefault();
    if (leaving) return;
    leaving = true;
    win?.webContents.send('closing');
    setTimeout(() => win?.destroy(), 2500);
  });
  win.on('closed', () => (win = null));
  // the game never leaves its own page
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(HOME)) e.preventDefault();
  });
  void win.loadURL(HOME + (process.argv.includes('--test') ? '?test' : ''));
}

const fromGame = (e) => win !== null && e.sender === win.webContents;
ipcMain.handle('is-fullscreen', (e) => fromGame(e) && win.isFullScreen());
ipcMain.on('toggle-fullscreen', (e) => {
  if (fromGame(e)) win.setFullScreen(!win.isFullScreen());
});
ipcMain.on('quit', (e) => {
  if (fromGame(e)) win.close();
});
ipcMain.on('saved', (e) => {
  if (fromGame(e)) win.destroy();
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    // no menu: its shortcuts (Ctrl+W, Ctrl+R) sit under the game's own keys
    Menu.setApplicationMenu(null);
    protocol.handle('fidai', serve);
    const allowed = new Set(['pointerLock', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(allowed.has(permission)));
    session.defaultSession.setPermissionCheckHandler((_w, permission) => allowed.has(permission));
    open();
  });
}
