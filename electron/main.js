// Electron main process for Sonora desktop.
// Serves the Next.js static export (out/) via a stable app://sonora/ origin so
// IndexedDB (Dexie), localStorage, playlists, and EQ profiles persist across restarts.
const {app, BrowserWindow, shell, Menu, protocol, net, ipcMain} = require('electron');
const fs = require('fs');
const path = require('path');
const {pathToFileURL} = require('url');
const {createWindowsVolumeBridge} = require('./win-volume');

const ROOT = path.join(__dirname, '..', 'out');
const APP_SCHEME = 'app';
const APP_HOST = 'sonora';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.lrc': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

// Must be registered before app 'ready'.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// Redirect user data (library DB, settings, lyric cache) off the C: drive.
// Env var SONORA_DATA_DIR wins so a user can override without touching code;
// otherwise app data goes to D:\Sonora Data (falls back to default if D: is
// unavailable).
try {
  const override = process.env.SONORA_DATA_DIR;
  const target = override && override.trim()
    ? override.trim()
    : path.join(process.env.SONORA_DATA_DRIVE || 'D:', 'Sonora Data');
  fs.mkdirSync(target, {recursive: true});
  app.setPath('userData', target);
} catch {
  // Keep default %APPDATA% location if the drive is unavailable.
}

const WINDOW_STATE_FILE = () => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
  try {
    const raw = fs.readFileSync(WINDOW_STATE_FILE(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const width = Number.isFinite(parsed.width) && parsed.width >= 900 ? parsed.width : 1280;
    const height = Number.isFinite(parsed.height) && parsed.height >= 600 ? parsed.height : 820;
    const x = Number.isFinite(parsed.x) ? parsed.x : undefined;
    const y = Number.isFinite(parsed.y) ? parsed.y : undefined;
    const maximized = Boolean(parsed.maximized);
    return {width, height, x, y, maximized};
  } catch {
    return null;
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      WINDOW_STATE_FILE(),
      JSON.stringify({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        maximized,
      }),
      'utf8'
    );
  } catch {
    // Non-fatal: ignore write failures.
  }
}

function resolveStaticFile(urlPath) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(urlPath || '/');
  } catch {
    return null;
  }
  if (cleanPath === '/' || cleanPath === '') cleanPath = '/index.html';
  const candidate = path.resolve(ROOT, cleanPath.replace(/^[/\\]+/, ''));
  const rel = path.relative(ROOT, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return {filePath: candidate, isImmutable: cleanPath.startsWith('/_next/static/')};
  }
  const fallback = path.join(ROOT, 'index.html');
  if (fs.existsSync(fallback)) {
    return {filePath: fallback, isImmutable: false};
  }
  return null;
}

let mainWindow = null;
let volumeBridge = null;

function createWindow() {
  const saved = loadWindowState();
  mainWindow = new BrowserWindow({
    width: saved?.width ?? 1280,
    height: saved?.height ?? 820,
    ...(saved?.x !== undefined && saved?.y !== undefined ? {x: saved.x, y: saved.y} : {}),
    minWidth: 900,
    minHeight: 600,
    title: 'Sonora',
    backgroundColor: '#0e0e0d',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    if (saved?.maximized) mainWindow.maximize();
    mainWindow.show();
  });

  // Open external links (e.g. GitHub release page) in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({url}) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return {action: 'deny'};
  });

  let saveTimer = null;
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveWindowState(mainWindow);
    }, 300);
  };
  mainWindow.on('resize', scheduleSave);
  mainWindow.on('move', scheduleSave);
  mainWindow.on('close', () => saveWindowState(mainWindow));
  mainWindow.on('closed', () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    mainWindow = null;
  });

  mainWindow.loadURL(`${APP_ORIGIN}/`);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    volumeBridge = createWindowsVolumeBridge((vol) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sonora:volume-changed', vol);
      }
    });
    ipcMain.handle('sonora:get-system-volume', () => volumeBridge.getVolume());
    ipcMain.handle('sonora:set-system-volume', (_event, vol) => volumeBridge.setVolume(vol));

    protocol.handle(APP_SCHEME, async (request) => {
      const parsed = new URL(request.url);
      if (parsed.hostname !== APP_HOST) {
        return new Response('Forbidden', {status: 403});
      }
      const resolved = resolveStaticFile(parsed.pathname);
      if (!resolved) {
        return new Response('Not found', {status: 404});
      }
      const ext = path.extname(resolved.filePath).toLowerCase();
      const resp = await net.fetch(pathToFileURL(resolved.filePath).toString());
      const headers = new Headers(resp.headers);
      headers.set('Content-Type', MIME[ext] || 'application/octet-stream');
      headers.set(
        'Cache-Control',
        resolved.isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache'
      );
      return new Response(resp.body, {
        status: resp.status,
        statusText: resp.statusText,
        headers,
      });
    });

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('will-quit', () => {
    if (volumeBridge) {
      volumeBridge.dispose();
      volumeBridge = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
