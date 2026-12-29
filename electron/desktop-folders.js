const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {Readable} = require('stream');

const MEDIA_PREFIX = '/__sonora_media/';
const SUPPORTED_EXTENSIONS = new Set(['flac', 'mp3', 'wav', 'm4a', 'ogg', 'opus', 'aac']);
const MAX_LRC_BYTES = 512 * 1024;
const MEDIA_ID_REGEX = /^[a-f0-9]{24}$/;

function makeMediaId(filePath) {
  const normalized = path.resolve(filePath).toLowerCase();
  return crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 24);
}

function loadSavedFolders(stateFile) {
  try {
    const raw = fs.readFileSync(stateFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (const item of parsed) {
      if (typeof item !== 'string' || !item.trim()) continue;
      const resolved = path.resolve(item);
      const key = resolved.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(resolved);
    }
    return out;
  } catch {
    return [];
  }
}

function saveFolders(stateFile, dirs) {
  const seen = new Set();
  const unique = [];
  for (const dir of dirs) {
    if (typeof dir !== 'string' || !dir.trim()) continue;
    const resolved = path.resolve(dir);
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(resolved);
  }
  fs.mkdirSync(path.dirname(stateFile), {recursive: true});
  fs.writeFileSync(stateFile, JSON.stringify(unique, null, 2), 'utf8');
  return unique;
}

function isAudioExtension(fileName) {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return false;
  return SUPPORTED_EXTENSIONS.has(fileName.slice(dot + 1).toLowerCase());
}

function walkDirectory(rootDir, visitedDirs, mediaMap, tracks, lyrics) {
  let realDir;
  try {
    realDir = fs.realpathSync(rootDir);
  } catch {
    return;
  }
  const realKey = realDir.toLowerCase();
  if (visitedDirs.has(realKey)) return;
  visitedDirs.add(realKey);

  let entries;
  try {
    entries = fs.readdirSync(rootDir, {withFileTypes: true});
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'}));

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      walkDirectory(fullPath, visitedDirs, mediaMap, tracks, lyrics);
      continue;
    }
    if (entry.isSymbolicLink()) {
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          walkDirectory(fullPath, visitedDirs, mediaMap, tracks, lyrics);
          continue;
        }
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }
    } else if (!entry.isFile()) {
      continue;
    }

    const lower = entry.name.toLowerCase();
    if (isAudioExtension(entry.name)) {
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      const id = makeMediaId(fullPath);
      mediaMap.set(id, fullPath);
      tracks.push({
        fileName: entry.name,
        size: stat.size,
        url: `${MEDIA_PREFIX}${id}`,
      });
    } else if (lower.endsWith('.lrc')) {
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > 0 && stat.size <= MAX_LRC_BYTES) {
          const text = fs.readFileSync(fullPath, 'utf8');
          lyrics.push({name: entry.name, text});
        }
      } catch {
        // Skip unreadable lyric files.
      }
    }
  }
}

function scanFolders(dirs, mediaMap) {
  const tracks = [];
  const lyrics = [];
  const folderNames = [];
  const visitedDirs = new Set();
  const seenFolders = new Set();

  for (const rawDir of dirs) {
    if (typeof rawDir !== 'string' || !rawDir.trim()) continue;
    const dir = path.resolve(rawDir);
    let stat;
    try {
      stat = fs.statSync(dir);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    const name = path.basename(dir) || dir;
    if (!seenFolders.has(name.toLowerCase())) {
      seenFolders.add(name.toLowerCase());
      folderNames.push(name);
    }
    walkDirectory(dir, visitedDirs, mediaMap, tracks, lyrics);
  }

  return {
    cancelled: false,
    tracks,
    lyrics,
    folderNames,
  };
}

function parseByteRange(rangeHeader, total) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  if (total <= 0) return 'unsatisfiable';

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return 'unsatisfiable';

  if (!startStr) {
    const suffixLen = Number(endStr);
    if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) return 'unsatisfiable';
    const start = Math.max(0, total - suffixLen);
    return {start, end: total - 1};
  }

  const start = Number(startStr);
  const end = endStr ? Number(endStr) : total - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= total ||
    end < start
  ) {
    return 'unsatisfiable';
  }
  return {start, end: Math.min(end, total - 1)};
}

function handleMediaRequest(filePath, request, mimeMap) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return new Response('Not found', {status: 404});
  }
  if (!stat.isFile()) {
    return new Response('Not found', {status: 404});
  }

  const total = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = mimeMap[ext] || 'application/octet-stream';
  const method = (request.method || 'GET').toUpperCase();
  const rangeHeader = request.headers.get('range');
  const range = parseByteRange(rangeHeader, total);

  if (range === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${total}`,
        'Accept-Ranges': 'bytes',
      },
    });
  }

  if (range) {
    const length = range.end - range.start + 1;
    const headers = {
      'Content-Type': contentType,
      'Content-Length': String(length),
      'Content-Range': `bytes ${range.start}-${range.end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    };
    if (method === 'HEAD') {
      return new Response(null, {status: 206, headers});
    }
    const stream = fs.createReadStream(filePath, {start: range.start, end: range.end});
    return new Response(Readable.toWeb(stream), {status: 206, headers});
  }

  const headers = {
    'Content-Type': contentType,
    'Content-Length': String(total),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
  };
  if (method === 'HEAD' || total === 0) {
    return new Response(null, {status: 200, headers});
  }
  const stream = fs.createReadStream(filePath);
  return new Response(Readable.toWeb(stream), {status: 200, headers});
}

module.exports = {
  MEDIA_PREFIX,
  MEDIA_ID_REGEX,
  makeMediaId,
  loadSavedFolders,
  saveFolders,
  scanFolders,
  parseByteRange,
  handleMediaRequest,
};
