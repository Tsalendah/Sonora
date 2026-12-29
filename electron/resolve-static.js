const fs = require('fs');
const path = require('path');

function resolveStaticFile(root, urlPath) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(urlPath || '/');
  } catch {
    return null;
  }
  if (cleanPath === '/' || cleanPath === '') cleanPath = '/index.html';
  const candidate = path.resolve(root, cleanPath.replace(/^[/\\]+/, ''));
  const rel = path.relative(root, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return {filePath: candidate, isImmutable: cleanPath.startsWith('/_next/static/')};
  }
  const fallback = path.join(root, 'index.html');
  if (fs.existsSync(fallback)) {
    return {filePath: fallback, isImmutable: false};
  }
  return null;
}

module.exports = {resolveStaticFile};
