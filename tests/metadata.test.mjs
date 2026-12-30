import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const rootDir = path.resolve(import.meta.dirname, '..');

function loadTs(relPath) {
  const fullPath = path.join(rootDir, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const mod = { exports: {} };
  const wrapper = vm.runInThisContext(
    `(function (module, exports, require) {\n${outputText}\n})`,
    { filename: fullPath }
  );
  wrapper(mod, mod.exports, (id) => (id === './constants' ? loadTs('lib/constants.ts') : {}));
  return mod.exports;
}

const { formatTime } = loadTs('lib/constants.ts');
const { parseGraphicEq } = loadTs('lib/eq-import.ts');
const { cleanTrackText } = loadTs('lib/lyrics.ts');
const { parseId3v2, parseFlac, findFlacNextBlock, parseLrc, buildM3U8Content } = loadTs('lib/metadata.ts');
const { resolveStaticFile } = require(path.join(rootDir, 'electron', 'resolve-static.js'));
const {
  MEDIA_PREFIX,
  COVER_PREFIX,
  loadSavedFolders,
  saveFolders,
  scanFolders,
  saveCoverThumbnail,
  clearCoverCache,
  parseByteRange,
} = require(path.join(rootDir, 'electron', 'desktop-folders.js'));
const {
  validateUpdateUrl,
  sanitizeInstallerName,
  cleanupOldUpdates,
} = require(path.join(rootDir, 'electron', 'desktop-updater.js'));

function encodeSynchsafe(n) {
  return [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
}

function makeId3v23(frames) {
  const chunks = frames.map(([id, text]) => {
    const idBytes = Buffer.from(id, 'ascii');
    const strBytes = Buffer.from(text, 'utf8');
    const payload = Buffer.concat([Buffer.from([3]), strBytes]); // UTF-8 encoding byte
    const size = Buffer.alloc(4);
    size.writeUInt32BE(payload.length, 0);
    return Buffer.concat([idBytes, size, Buffer.from([0, 0]), payload]);
  });
  const body = Buffer.concat(chunks);
  const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, ...encodeSynchsafe(body.length)]);
  const full = Buffer.concat([header, body]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

function makeFlacVorbis(comments) {
  const vendor = Buffer.from('test', 'utf8');
  const vendorLen = Buffer.alloc(4);
  vendorLen.writeUInt32LE(vendor.length, 0);

  const count = Buffer.alloc(4);
  count.writeUInt32LE(comments.length, 0);

  const entries = comments.map((entry) => {
    const buf = Buffer.from(entry, 'utf8');
    const len = Buffer.alloc(4);
    len.writeUInt32LE(buf.length, 0);
    return Buffer.concat([len, buf]);
  });

  const blockBody = Buffer.concat([vendorLen, vendor, count, ...entries]);
  const blockHeader = Buffer.from([
    0x80 | 4, // isLast + VORBIS_COMMENT (type 4)
    (blockBody.length >> 16) & 0xff,
    (blockBody.length >> 8) & 0xff,
    blockBody.length & 0xff,
  ]);

  return Buffer.concat([Buffer.from('fLaC', 'ascii'), blockHeader, blockBody]);
}

test('parseId3v2 reads TIT2, TPE1, and TALB from ID3v2.3', () => {
  const buf = makeId3v23([
    ['TIT2', 'Midnight'],
    ['TPE1', 'Sonora'],
    ['TALB', 'Test Album'],
  ]);
  const tags = parseId3v2(buf);
  assert.deepEqual(tags, {
    title: 'Midnight',
    artist: 'Sonora',
    album: 'Test Album',
  });
});

test('parseId3v2 returns empty object for short or non-ID3 buffers', () => {
  assert.deepEqual(parseId3v2(new ArrayBuffer(4)), {});
  const fake = Buffer.from('RIFF0000WAVE', 'ascii');
  assert.deepEqual(
    parseId3v2(fake.buffer.slice(fake.byteOffset, fake.byteOffset + fake.byteLength)),
    {}
  );
});

test('parseFlac reads VORBIS_COMMENT fields', () => {
  const flac = makeFlacVorbis(['TITLE=Glass Horizon', 'ARTIST=Ensemble', 'ALBUM=Loop']);
  const tags = parseFlac(flac.buffer.slice(flac.byteOffset, flac.byteOffset + flac.byteLength));
  assert.deepEqual(tags, {
    title: 'Glass Horizon',
    artist: 'Ensemble',
    album: 'Loop',
  });
});

test('parseFlac skips a prepended ID3v2 header before fLaC', () => {
  const id3 = Buffer.from(makeId3v23([['TIT2', 'Ignored']]));
  const flac = makeFlacVorbis(['TITLE=Real Title', 'ARTIST=Real Artist']);
  const combined = Buffer.concat([id3, flac]);
  const tags = parseFlac(
    combined.buffer.slice(combined.byteOffset, combined.byteOffset + combined.byteLength)
  );
  assert.deepEqual(tags, {
    title: 'Real Title',
    artist: 'Real Artist',
  });
});

test('parseLrc handles multi-timestamps, 3-digit minutes, and negative offset clamped >= 0', () => {
  const raw = [
    '[offset:-500]',
    '[00:00.20]Start',
    '[00:05.00][105:02.50]Chorus',
  ].join('\n');
  const lines = parseLrc(raw);
  assert.deepEqual(lines, [
    { time: 0, text: 'Start' },
    { time: 4.5, text: 'Chorus' },
    { time: 6302, text: 'Chorus' },
  ]);
});

test('buildM3U8Content strips CR and LF from metadata fields', () => {
  const out = buildM3U8Content('My\r\n#EXT-INJECT List', [
    {
      duration: 123.6,
      artist: 'Art\nist',
      title: 'Song\r\n#EXTINF:0,Fake',
      fileName: 'a\nb.mp3',
    },
  ]);
  const lines = out.trim().split('\r\n');
  assert.deepEqual(lines, [
    '#EXTM3U',
    '#PLAYLIST:My #EXT-INJECT List',
    '#EXTINF:124,Art ist - Song #EXTINF:0,Fake',
    'a b.mp3',
  ]);
});

test('formatTime formats seconds, minutes, hours, and invalid inputs', () => {
  assert.equal(formatTime(NaN), '0:00');
  assert.equal(formatTime(Infinity), '0:00');
  assert.equal(formatTime(-5), '0:00');
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(59.9), '0:59');
  assert.equal(formatTime(60), '1:00');
  assert.equal(formatTime(3599), '59:59');
  assert.equal(formatTime(3600), '1:00:00');
  assert.equal(formatTime(3723), '1:02:03');
  assert.equal(formatTime(42127), '11:42:07');
});

test('parseGraphicEq handles explicit preamp, auto preamp, clamping, and invalid input', () => {
  assert.equal(parseGraphicEq(''), null);
  assert.equal(parseGraphicEq('20 1.0'), null);

  const parsed = parseGraphicEq('Preamp: -3.5 dB\nGraphicEQ: 20 15.0; 1000 0.0; 20000 -18.0');
  assert.ok(parsed);
  assert.equal(parsed.preamp, -3.5);
  assert.equal(parsed.bands.length, 10);
  assert.equal(parsed.bands[0], 12);
  assert.equal(parsed.bands[5], 0);
  assert.equal(parsed.bands[9], -12);

  const auto = parseGraphicEq('GraphicEQ: 20 4.0; 20000 4.0');
  assert.ok(auto);
  assert.equal(auto.preamp, -4);
});

test('cleanTrackText strips video/lyrics tags and extra spaces', () => {
  assert.equal(cleanTrackText('Song Name (Official Music Video) [Lyrics]'), 'Song Name');
  assert.equal(cleanTrackText('Track (feat. Guest Artist)  (Remastered 2024)'), 'Track');
  assert.equal(cleanTrackText(''), '');
});

test('resolveStaticFile blocks path traversal and flags immutable assets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-static-'));
  try {
    const indexPath = path.join(dir, 'index.html');
    const chunkDir = path.join(dir, '_next', 'static');
    const chunkPath = path.join(chunkDir, 'app.js');
    fs.mkdirSync(chunkDir, { recursive: true });
    fs.writeFileSync(indexPath, '<html></html>');
    fs.writeFileSync(chunkPath, 'console.log(1);');

    assert.deepEqual(resolveStaticFile(dir, '/'), { filePath: indexPath, isImmutable: false });
    assert.deepEqual(resolveStaticFile(dir, '/_next/static/app.js'), {
      filePath: chunkPath,
      isImmutable: true,
    });
    assert.deepEqual(resolveStaticFile(dir, '/library'), { filePath: indexPath, isImmutable: false });
    assert.equal(resolveStaticFile(dir, '/../../etc/passwd'), null);
    assert.equal(resolveStaticFile(dir, '/%E0%A4%A'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('desktop-folders persists unique dirs, scans recursively, and parses byte ranges', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-folders-'));
  try {
    const stateFile = path.join(dir, 'folders.json');
    const musicDir = path.join(dir, 'Music');
    const subDir = path.join(musicDir, 'Album');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(subDir, 'track.flac'), Buffer.alloc(10));
    fs.writeFileSync(path.join(subDir, 'track.lrc'), '[00:01.00]Hello');
    fs.writeFileSync(path.join(subDir, 'notes.txt'), 'ignore me');

    saveFolders(stateFile, [musicDir, musicDir, path.join(dir, 'Missing')]);
    const loaded = loadSavedFolders(stateFile);
    assert.equal(loaded.length, 2);

    const mediaMap = new Map();
    const res = scanFolders(loaded, mediaMap);
    assert.equal(res.cancelled, false);
    assert.deepEqual(res.folderNames, ['Music']);
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].fileName, 'track.flac');
    assert.equal(res.tracks[0].size, 10);
    assert.ok(res.tracks[0].url.startsWith(MEDIA_PREFIX));
    assert.equal(mediaMap.size, 1);
    assert.equal(res.lyrics.length, 1);
    assert.equal(res.lyrics[0].name, 'track.lrc');

    assert.deepEqual(parseByteRange('bytes=0-4', 10), { start: 0, end: 4 });
    assert.deepEqual(parseByteRange('bytes=6-', 10), { start: 6, end: 9 });
    assert.deepEqual(parseByteRange('bytes=-3', 10), { start: 7, end: 9 });
    assert.equal(parseByteRange('bytes=10-', 10), 'unsatisfiable');
    assert.equal(parseByteRange('bytes=5-2', 10), 'unsatisfiable');
    assert.equal(parseByteRange('bytes=0-1', 0), 'unsatisfiable');
    assert.equal(parseByteRange(null, 10), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('desktop-updater validates GitHub HTTPS URLs and sanitizes installer filenames', () => {
  assert.ok(validateUpdateUrl('https://github.com/Tsalendah/Sonora/releases/download/v1.9.1/sonora.exe'));
  assert.ok(validateUpdateUrl('https://objects.githubusercontent.com/abc/sonora.exe'));
  assert.equal(validateUpdateUrl('http://github.com/Tsalendah/Sonora/releases/download/v1.9.1/sonora.exe'), null);
  assert.equal(validateUpdateUrl('https://evil.example.com/sonora.exe'), null);
  assert.equal(validateUpdateUrl('not-a-url'), null);

  assert.equal(sanitizeInstallerName('../../sonora-v1.9.2-setup-x64.exe'), 'sonora-v1.9.2-setup-x64.exe');
  assert.equal(sanitizeInstallerName('bad.msi'), 'sonora-update-setup-x64.exe');
  assert.equal(sanitizeInstallerName(''), 'sonora-update-setup-x64.exe');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-upd-clean-'));
  try {
    fs.writeFileSync(path.join(tmp, 'sonora-v1.9.1-setup-x64.exe'), 'old');
    fs.writeFileSync(path.join(tmp, 'sonora-v1.9.2-setup-x64.exe'), 'new');
    fs.writeFileSync(path.join(tmp, 'keep.txt'), 'note');
    assert.equal(cleanupOldUpdates(tmp, 'sonora-v1.9.2-setup-x64.exe'), 1);
    assert.deepEqual(fs.readdirSync(tmp).sort(), ['keep.txt', 'sonora-v1.9.2-setup-x64.exe']);
    assert.equal(cleanupOldUpdates(tmp), 1);
    assert.deepEqual(fs.readdirSync(tmp), ['keep.txt']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('findFlacNextBlock locates truncated PICTURE blocks and skips oversized non-picture blocks', () => {
  const picLen = 500;
  const picHeader = Buffer.from([
    0x80 | 6,
    (picLen >> 16) & 0xff,
    (picLen >> 8) & 0xff,
    picLen & 0xff,
  ]);
  const truncPic = Buffer.concat([Buffer.from('fLaC', 'ascii'), picHeader, Buffer.alloc(10)]);
  assert.deepEqual(
    findFlacNextBlock(truncPic.buffer.slice(truncPic.byteOffset, truncPic.byteOffset + truncPic.byteLength)),
    { nextOffset: 4, done: false, pictureOffset: 8, pictureLength: 500 }
  );

  const padLen = 400;
  const padHeader = Buffer.from([
    1, // PADDING, not last
    (padLen >> 16) & 0xff,
    (padLen >> 8) & 0xff,
    padLen & 0xff,
  ]);
  const truncPad = Buffer.concat([Buffer.from('fLaC', 'ascii'), padHeader, Buffer.alloc(10)]);
  assert.deepEqual(
    findFlacNextBlock(truncPad.buffer.slice(truncPad.byteOffset, truncPad.byteOffset + truncPad.byteLength)),
    { nextOffset: 8 + padLen, done: false }
  );
});

test('desktop-folders detects sidecar cover, persists cover thumbnails, and clears cache', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-covers-'));
  try {
    const musicDir = path.join(dir, 'Music');
    const cacheDir = path.join(dir, 'cover-cache');
    fs.mkdirSync(musicDir, { recursive: true });
    fs.writeFileSync(path.join(musicDir, 'song.flac'), Buffer.alloc(16));
    fs.writeFileSync(path.join(musicDir, 'cover.jpg'), Buffer.alloc(64, 0xff));

    const mediaMap = new Map();
    const coverMap = new Map();
    const first = scanFolders([musicDir], mediaMap, coverMap, cacheDir);
    assert.equal(first.tracks.length, 1);
    assert.equal(first.tracks[0].coverUrl, undefined);
    assert.ok(first.tracks[0].folderCoverUrl.startsWith(COVER_PREFIX));

    const key = 'song.flac::16';
    assert.equal(saveCoverThumbnail(cacheDir, coverMap, key, 'text/plain', Buffer.alloc(64)), null);
    assert.equal(saveCoverThumbnail(cacheDir, coverMap, key, 'image/webp', Buffer.alloc(10)), null);
    const saved = saveCoverThumbnail(cacheDir, coverMap, key, 'image/webp', Buffer.alloc(64, 0xaa));
    assert.ok(saved && saved.coverUrl.startsWith(COVER_PREFIX));

    const secondCoverMap = new Map();
    const second = scanFolders([musicDir], new Map(), secondCoverMap, cacheDir);
    assert.equal(second.tracks[0].coverUrl, saved.coverUrl);
    assert.ok(secondCoverMap.has(saved.id));

    clearCoverCache(cacheDir, secondCoverMap);
    assert.equal(secondCoverMap.size, 0);
    assert.equal(fs.existsSync(cacheDir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
