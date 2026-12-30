const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');

const MAX_REDIRECTS = 5;

function validateUpdateUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && !host.endsWith('.githubusercontent.com')) {
    return null;
  }
  return parsed;
}

function sanitizeInstallerName(rawName) {
  const base = path.basename(String(rawName || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (!base || !base.toLowerCase().endsWith('.exe')) {
    return 'sonora-update-setup-x64.exe';
  }
  return base;
}

function downloadFileWithRedirects(rawUrl, destPath, onProgress, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    const parsed = validateUpdateUrl(rawUrl);
    if (!parsed) {
      reject(new Error('Untrusted update URL'));
      return;
    }

    const req = https.get(
      parsed,
      {
        headers: {
          'User-Agent': 'Sonora-Desktop',
          Accept: 'application/octet-stream',
        },
        timeout: 30000,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          const location = res.headers.location;
          res.resume();
          if (!location || redirectsLeft <= 0) {
            reject(new Error('Too many redirects'));
            return;
          }
          let nextUrl;
          try {
            nextUrl = new URL(location, parsed).href;
          } catch {
            reject(new Error('Invalid redirect URL'));
            return;
          }
          downloadFileWithRedirects(nextUrl, destPath, onProgress, redirectsLeft - 1)
            .then(resolve)
            .catch(reject);
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`Download failed with HTTP ${status}`));
          return;
        }

        const total = Number(res.headers['content-length']) || 0;
        let downloaded = 0;
        let lastEmit = 0;

        fs.mkdirSync(path.dirname(destPath), {recursive: true});
        const out = fs.createWriteStream(destPath);

        const cleanupOnError = (err) => {
          out.destroy();
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
          } catch {
            // Ignore cleanup failures.
          }
          reject(err);
        };

        res.on('data', (chunk) => {
          downloaded += chunk.length;
          const now = Date.now();
          if (typeof onProgress === 'function' && (now - lastEmit >= 100 || (total > 0 && downloaded >= total))) {
            lastEmit = now;
            const progress = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
            onProgress({progress, downloaded, total});
          }
        });

        res.on('error', cleanupOnError);
        out.on('error', cleanupOnError);
        out.on('finish', () => {
          out.close(() => {
            if (downloaded <= 0) {
              cleanupOnError(new Error('Downloaded file is empty'));
              return;
            }
            if (typeof onProgress === 'function') {
              onProgress({progress: 100, downloaded, total: total || downloaded});
            }
            resolve(downloaded);
          });
        });

        res.pipe(out);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Download timed out'));
    });
    req.on('error', reject);
  });
}

function cleanupOldUpdates(updatesDir = path.join(os.tmpdir(), 'sonora-updates'), keepFileName = '') {
  const keepLower = String(keepFileName || '').toLowerCase();
  let removed = 0;
  let entries;
  try {
    entries = fs.readdirSync(updatesDir, {withFileTypes: true});
  } catch {
    return removed;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (!lower.endsWith('.exe') || (keepLower && lower === keepLower)) continue;
    try {
      fs.unlinkSync(path.join(updatesDir, entry.name));
      removed += 1;
    } catch {
      // Ignore locked/in-use installer files.
    }
  }
  return removed;
}

async function downloadAndLaunchUpdate(rawUrl, rawFileName, openPathFn, onProgress) {
  const safeName = sanitizeInstallerName(rawFileName);
  const updatesDir = path.join(os.tmpdir(), 'sonora-updates');
  cleanupOldUpdates(updatesDir, safeName);
  const destPath = path.join(updatesDir, safeName);
  const size = await downloadFileWithRedirects(rawUrl, destPath, onProgress);

  let installError = '';
  let installPrompted = false;
  try {
    const err = await openPathFn(destPath);
    if (err) {
      installError = err;
    } else {
      installPrompted = true;
    }
  } catch (e) {
    installError = e && e.message ? e.message : String(e);
  }

  return {
    path: destPath,
    fileName: safeName,
    size,
    installPrompted,
    ...(installError ? {installError} : {}),
  };
}

module.exports = {
  validateUpdateUrl,
  sanitizeInstallerName,
  cleanupOldUpdates,
  downloadAndLaunchUpdate,
};
