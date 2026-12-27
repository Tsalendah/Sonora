import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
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

const { parseId3v2, parseFlac, parseLrc, buildM3U8Content } = loadTs('lib/metadata.ts');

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
