import { DEFAULT_ACCENT, SUPPORTED_AUDIO_EXTENSIONS } from './constants';
import type { AudioFormat, DominantColor, LyricLine, Track } from './types';

export function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

export function getBaseName(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return (idx >= 0 ? fileName.slice(0, idx) : fileName).trim().toLowerCase();
}

export function normalizeBaseKey(fileName: string): string {
  return getBaseName(fileName).replace(/\s+/g, ' ');
}

export function isSupportedAudioFile(file: File): boolean {
  const ext = getExtension(file.name);
  if ((SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext)) return true;
  if (file.type && file.type.startsWith('audio/')) return true;
  return false;
}

export function detectFormat(fileName: string): AudioFormat {
  const ext = getExtension(fileName).toUpperCase();
  if (ext === 'FLAC' || ext === 'MP3' || ext === 'WAV' || ext === 'M4A' || ext === 'OGG') {
    return ext;
  }
  if (ext === 'OPUS') return 'OGG';
  if (ext === 'AAC') return 'M4A';
  return 'AUDIO';
}

export function makeTrackKey(fileName: string, fileSize: number): string {
  return `${fileName.toLowerCase()}::${fileSize}`;
}

export function parseFileNameFallback(fileName: string): { artist: string; title: string } {
  const withoutExt = fileName.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
  // Match "Artist - Title" or "01. Artist - Title"
  const cleaned = withoutExt.replace(/^\d{1,3}[\s.\-_]+/, '');
  const split = cleaned.split(/\s+-\s+/);
  if (split.length >= 2) {
    return {
      artist: split[0].trim() || 'Unknown Artist',
      title: split.slice(1).join(' - ').trim() || cleaned,
    };
  }
  return {
    artist: 'Unknown Artist',
    title: cleaned || withoutExt || 'Untitled Track',
  };
}

// Binary metadata parsers (ID3v2 and FLAC)

interface ParsedTags {
  title?: string;
  artist?: string;
  album?: string;
  coverUrl?: string;
  bitrate?: number;
  sampleRate?: number;
}

const MPEG1_BITRATES: Record<number, readonly number[]> = {
  3: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0], // Layer I
  2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0], // Layer II
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0], // Layer III
};

const MPEG2_BITRATES: Record<number, readonly number[]> = {
  3: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0], // Layer I
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0], // Layer II
  1: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0], // Layer III
};

const MPEG_SAMPLE_RATES: Record<number, readonly number[]> = {
  3: [44100, 48000, 32000], // MPEG1
  2: [22050, 24000, 16000], // MPEG2
  0: [11025, 12000, 8000], // MPEG2.5
};

function parseMpegFrameHeader(bytes: Uint8Array, offset: number): {
  versionBits: number;
  layerBits: number;
  bitrate: number;
  sampleRate: number;
  frameLength: number;
} | null {
  if (offset + 4 > bytes.length) return null;
  if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) return null;

  const versionBits = (bytes[offset + 1] >> 3) & 0x03;
  const layerBits = (bytes[offset + 1] >> 1) & 0x03;
  if (versionBits === 1 || layerBits === 0) return null;

  const bitrateIdx = (bytes[offset + 2] >> 4) & 0x0f;
  const srIdx = (bytes[offset + 2] >> 2) & 0x03;
  const padding = (bytes[offset + 2] >> 1) & 0x01;
  if (bitrateIdx === 0 || bitrateIdx === 15 || srIdx === 3) return null;

  const bitrateTable = versionBits === 3 ? MPEG1_BITRATES[layerBits] : MPEG2_BITRATES[layerBits];
  const sampleRateTable = MPEG_SAMPLE_RATES[versionBits];
  const bitrate = bitrateTable?.[bitrateIdx] ?? 0;
  const sampleRate = sampleRateTable?.[srIdx] ?? 0;
  if (bitrate <= 0 || sampleRate <= 0) return null;

  let frameLength = 0;
  if (layerBits === 3) {
    frameLength = Math.floor(((12 * bitrate * 1000) / sampleRate + padding) * 4);
  } else if (layerBits === 1 && versionBits !== 3) {
    frameLength = Math.floor((72 * bitrate * 1000) / sampleRate + padding);
  } else {
    frameLength = Math.floor((144 * bitrate * 1000) / sampleRate + padding);
  }
  if (frameLength < 4) return null;

  return { versionBits, layerBits, bitrate, sampleRate, frameLength };
}

function findMpegAudioInfo(
  bytes: Uint8Array,
  startOffset: number
): { bitrate: number; sampleRate: number } | null {
  const limit = Math.min(bytes.length - 4, startOffset + 65536);
  for (let i = startOffset; i <= limit; i++) {
    const first = parseMpegFrameHeader(bytes, i);
    if (!first) continue;
    const nextOffset = i + first.frameLength;
    if (nextOffset + 4 <= bytes.length) {
      const second = parseMpegFrameHeader(bytes, nextOffset);
      if (
        !second ||
        second.versionBits !== first.versionBits ||
        second.layerBits !== first.layerBits ||
        second.sampleRate !== first.sampleRate
      ) {
        continue;
      }
    }
    return { bitrate: first.bitrate, sampleRate: first.sampleRate };
  }
  return null;
}

function readSynchsafeInt(view: DataView, offset: number): number {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 1 || encoding === 2) {
      const dec = new TextDecoder(encoding === 1 ? 'utf-16' : 'utf-16be');
      return dec.decode(bytes).replace(/\0/g, '').trim();
    }
    if (encoding === 3) {
      return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
    }
    return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').trim();
  }
}

export function parseId3v2(buffer: ArrayBuffer): ParsedTags {
  const tags: ParsedTags = {};
  if (buffer.byteLength < 10) return tags;
  const view = new DataView(buffer);
  const magic =
    String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2));
  if (magic !== 'ID3') return tags;

  const major = view.getUint8(3); // 2, 3, or 4
  const flags = view.getUint8(5);
  const tagSize = readSynchsafeInt(view, 6);
  const endOffset = Math.min(buffer.byteLength, 10 + tagSize);

  let offset = 10;
  // Skip extended header if present
  if ((flags & 0x40) !== 0 && offset + 4 <= endOffset) {
    const extSize =
      major === 4 ? readSynchsafeInt(view, offset) : view.getUint32(offset, false);
    offset += major === 4 ? extSize : extSize + 4;
  }

  const bytes = new Uint8Array(buffer);

  while (offset < endOffset) {
    if (major === 2) {
      if (offset + 6 > endOffset) break;
      const frameId = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2]
      );
      if (frameId === '\0\0\0') break;
      const size = (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5];
      if (size <= 0 || offset + 6 + size > endOffset) break;
      const payload = bytes.subarray(offset + 6, offset + 6 + size);
      if (frameId === 'TT2' && payload.length > 1) {
        tags.title = decodeId3Text(payload.subarray(1), payload[0]);
      } else if (frameId === 'TP1' && payload.length > 1) {
        tags.artist = decodeId3Text(payload.subarray(1), payload[0]);
      } else if (frameId === 'TAL' && payload.length > 1) {
        tags.album = decodeId3Text(payload.subarray(1), payload[0]);
      } else if (frameId === 'PIC' && !tags.coverUrl && payload.length > 6) {
        const enc = payload[0];
        const imgFmt = String.fromCharCode(payload[1], payload[2], payload[3]).toLowerCase();
        const mime = imgFmt === 'png' ? 'image/png' : 'image/jpeg';
        let pos = 5; // skip picture type
        pos = findNullTerminator(payload, pos, enc);
        if (pos < payload.length) {
          const imgBytes = payload.slice(pos);
          tags.coverUrl = URL.createObjectURL(new Blob([imgBytes], { type: mime }));
        }
      }
      offset += 6 + size;
    } else {
      if (offset + 10 > endOffset) break;
      const frameId = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
      );
      if (frameId === '\0\0\0\0') break;
      const size =
        major === 4 ? readSynchsafeInt(view, offset + 4) : view.getUint32(offset + 4, false);
      if (size <= 0 || offset + 10 + size > endOffset) break;
      const payload = bytes.subarray(offset + 10, offset + 10 + size);
      if (frameId === 'TIT2' && payload.length > 1) {
        tags.title = decodeId3Text(payload.subarray(1), payload[0]);
      } else if (frameId === 'TPE1' && payload.length > 1) {
        tags.artist = decodeId3Text(payload.subarray(1), payload[0]);
      } else if (frameId === 'TALB' && payload.length > 1) {
        tags.album = decodeId3Text(payload.subarray(1), payload[0]);
      } else if (frameId === 'APIC' && !tags.coverUrl && payload.length > 4) {
        const enc = payload[0];
        let pos = 1;
        while (pos < payload.length && payload[pos] !== 0) pos++;
        const mime =
          new TextDecoder('iso-8859-1').decode(payload.subarray(1, pos)) || 'image/jpeg';
        pos += 2; // null + picture type byte
        pos = findNullTerminator(payload, pos, enc);
        if (pos < payload.length) {
          const imgBytes = payload.slice(pos);
          if (imgBytes.byteLength > 32) {
            tags.coverUrl = URL.createObjectURL(new Blob([imgBytes], { type: mime }));
          }
        }
      }
      offset += 10 + size;
    }
  }

  const tagEndOffset = 10 + tagSize + ((flags & 0x10) !== 0 ? 10 : 0);
  if (tagEndOffset < bytes.length) {
    const mpeg = findMpegAudioInfo(bytes, tagEndOffset);
    if (mpeg) {
      tags.bitrate = mpeg.bitrate;
      tags.sampleRate = mpeg.sampleRate;
    }
  }

  return tags;
}

function findNullTerminator(bytes: Uint8Array, start: number, encoding: number): number {
  let pos = start;
  if (encoding === 1 || encoding === 2) {
    while (pos + 1 < bytes.length) {
      if (bytes[pos] === 0 && bytes[pos + 1] === 0) return pos + 2;
      pos += 2;
    }
    return bytes.length;
  }
  while (pos < bytes.length && bytes[pos] !== 0) pos++;
  return pos + 1;
}

const MAX_FLAC_PICTURE_BYTES = 20 * 1024 * 1024;

function parseFlacPictureBlock(bytes: Uint8Array, offset: number, blockLength: number): string | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('iso-8859-1');
  let p = offset + 4; // skip picture type
  if (p + 4 > offset + blockLength) return undefined;
  const mimeLen = view.getUint32(p, false);
  p += 4;
  if (p + mimeLen + 4 > offset + blockLength) return undefined;
  const rawMime = decoder.decode(bytes.subarray(p, p + mimeLen)).trim();
  if (rawMime === '-->') return undefined;
  const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime || 'image/jpeg';
  p += mimeLen;
  const descLen = view.getUint32(p, false);
  p += 4 + descLen + 16; // skip width, height, depth, colors
  if (p + 4 > offset + blockLength) return undefined;
  const dataLen = view.getUint32(p, false);
  p += 4;
  if (dataLen <= 32 || p + dataLen > offset + blockLength) return undefined;
  const imgBytes = bytes.slice(p, p + dataLen);
  return URL.createObjectURL(new Blob([imgBytes], { type: mime }));
}

function getFlacMetadataStart(buffer: ArrayBuffer): number {
  if (buffer.byteLength < 8) return -1;
  const view = new DataView(buffer);
  let startOffset = 0;
  if (
    buffer.byteLength >= 10 &&
    String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2)) === 'ID3'
  ) {
    const flags = view.getUint8(5);
    const tagSize = readSynchsafeInt(view, 6);
    startOffset = 10 + tagSize + ((flags & 0x10) !== 0 ? 10 : 0);
  }
  if (startOffset + 8 > buffer.byteLength) return -1;
  const magic = String.fromCharCode(
    view.getUint8(startOffset),
    view.getUint8(startOffset + 1),
    view.getUint8(startOffset + 2),
    view.getUint8(startOffset + 3)
  );
  return magic === 'fLaC' ? startOffset + 4 : -1;
}

export function findFlacNextBlock(
  buffer: ArrayBuffer
): { nextOffset: number; done: boolean; pictureOffset?: number; pictureLength?: number } {
  const start = getFlacMetadataStart(buffer);
  if (start < 0) return { nextOffset: -1, done: true };
  const view = new DataView(buffer);
  let offset = start;
  while (offset + 4 <= buffer.byteLength) {
    const header = view.getUint8(offset);
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLength =
      (view.getUint8(offset + 1) << 16) |
      (view.getUint8(offset + 2) << 8) |
      view.getUint8(offset + 3);
    const bodyOffset = offset + 4;
    if (bodyOffset + blockLength > buffer.byteLength) {
      if (blockType === 6 && blockLength > 32 && blockLength <= MAX_FLAC_PICTURE_BYTES) {
        return {
          nextOffset: offset,
          done: false,
          pictureOffset: bodyOffset,
          pictureLength: blockLength,
        };
      }
      return { nextOffset: bodyOffset + blockLength, done: isLast };
    }
    offset = bodyOffset + blockLength;
    if (isLast) return { nextOffset: offset, done: true };
  }
  return { nextOffset: offset, done: false };
}

export async function fetchFlacCoverOverRange(
  url: string,
  initialBuffer: ArrayBuffer
): Promise<string | null> {
  const readRange = async (start: number, end: number): Promise<ArrayBuffer | null> => {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
      return res.ok || res.status === 206 ? await res.arrayBuffer() : null;
    } catch {
      return null;
    }
  };

  let state = findFlacNextBlock(initialBuffer);
  if (state.done || state.nextOffset < 0) return null;

  if (state.pictureOffset !== undefined && state.pictureLength !== undefined) {
    const picBuf = await readRange(
      state.pictureOffset,
      state.pictureOffset + state.pictureLength - 1
    );
    if (!picBuf || picBuf.byteLength < state.pictureLength) return null;
    return parseFlacPictureBlock(new Uint8Array(picBuf), 0, state.pictureLength) ?? null;
  }

  let cursor = state.nextOffset;
  for (let i = 0; i < 16; i++) {
    const hdrBuf = await readRange(cursor, cursor + 3);
    if (!hdrBuf || hdrBuf.byteLength < 4) return null;
    const view = new DataView(hdrBuf);
    const header = view.getUint8(0);
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLength =
      (view.getUint8(1) << 16) | (view.getUint8(2) << 8) | view.getUint8(3);
    const bodyStart = cursor + 4;
    if (blockType === 6 && blockLength > 32 && blockLength <= MAX_FLAC_PICTURE_BYTES) {
      const picBuf = await readRange(bodyStart, bodyStart + blockLength - 1);
      if (!picBuf || picBuf.byteLength < blockLength) return null;
      const cover = parseFlacPictureBlock(new Uint8Array(picBuf), 0, blockLength);
      if (cover) return cover;
    }
    if (isLast) return null;
    cursor = bodyStart + blockLength;
  }
  return null;
}

export function parseFlac(buffer: ArrayBuffer): ParsedTags {
  const tags: ParsedTags = {};
  const start = getFlacMetadataStart(buffer);
  if (start < 0) return tags;
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let offset = start;

  while (offset + 4 <= buffer.byteLength) {
    const header = view.getUint8(offset);
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLength =
      (view.getUint8(offset + 1) << 16) |
      (view.getUint8(offset + 2) << 8) |
      view.getUint8(offset + 3);
    offset += 4;

    if (offset + blockLength > buffer.byteLength) break;

    if (blockType === 0 && blockLength >= 34) {
      const sampleRate =
        (bytes[offset + 10] << 12) |
        (bytes[offset + 11] << 4) |
        (bytes[offset + 12] >> 4);
      if (sampleRate > 0) {
        tags.sampleRate = sampleRate;
      }
    } else if (blockType === 4) {
      // VORBIS_COMMENT (little-endian lengths)
      const decoder = new TextDecoder('utf-8');
      let p = offset;
      if (p + 4 <= offset + blockLength) {
        const vendorLen = view.getUint32(p, true);
        p += 4 + vendorLen;
        if (p + 4 <= offset + blockLength) {
          const commentCount = view.getUint32(p, true);
          p += 4;
          for (let i = 0; i < commentCount && p + 4 <= offset + blockLength; i++) {
            const cLen = view.getUint32(p, true);
            p += 4;
            if (p + cLen > offset + blockLength) break;
            const entry = decoder.decode(bytes.subarray(p, p + cLen));
            p += cLen;
            const eqIdx = entry.indexOf('=');
            if (eqIdx > 0) {
              const key = entry.slice(0, eqIdx).toUpperCase();
              const val = entry.slice(eqIdx + 1).trim();
              if (key === 'TITLE' && val) tags.title = val;
              else if (key === 'ARTIST' && val) tags.artist = val;
              else if (key === 'ALBUM' && val) tags.album = val;
            }
          }
        }
      }
    } else if (blockType === 6 && !tags.coverUrl) {
      const cover = parseFlacPictureBlock(bytes, offset, blockLength);
      if (cover) tags.coverUrl = cover;
    }

    offset += blockLength;
    if (isLast) break;
  }

  return tags;
}

export async function downscaleCoverUrl(sourceUrl: string, maxSize = 160): Promise<string> {
  if (typeof window === 'undefined' || typeof createImageBitmap !== 'function') {
    return sourceUrl;
  }
  let bitmap: ImageBitmap | null = null;
  try {
    const res = await fetch(sourceUrl);
    if (!res.ok) return sourceUrl;
    const blob = await res.blob();
    bitmap = await createImageBitmap(blob);
    const maxDim = Math.max(bitmap.width, bitmap.height);
    if (maxDim <= maxSize || bitmap.width <= 0 || bitmap.height <= 0) {
      return sourceUrl;
    }
    const scale = maxSize / maxDim;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return sourceUrl;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const thumbBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (b) => {
          if (b) {
            resolve(b);
            return;
          }
          canvas.toBlob((jpg) => resolve(jpg), 'image/jpeg', 0.82);
        },
        'image/webp',
        0.82
      );
    });
    if (!thumbBlob) return sourceUrl;
    const thumbUrl = URL.createObjectURL(thumbBlob);
    URL.revokeObjectURL(sourceUrl);
    return thumbUrl;
  } catch {
    return sourceUrl;
  } finally {
    bitmap?.close();
  }
}

export async function readAudioMetadata(file: File): Promise<ParsedTags> {
  const format = detectFormat(file.name);
  try {
    // Read up to first 6MB so embedded album art is captured without reading giant WAV/FLAC bodies
    const sliceSize = Math.min(file.size, 6 * 1024 * 1024);
    const buffer = await file.slice(0, sliceSize).arrayBuffer();
    const tags = format === 'MP3' ? parseId3v2(buffer) : format === 'FLAC' ? parseFlac(buffer) : {};
    if (tags.coverUrl) {
      tags.coverUrl = await downscaleCoverUrl(tags.coverUrl, 160);
    }
    return tags;
  } catch {
    // Fall back cleanly to filename parsing
  }
  return {};
}

export function probeAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (val: number) => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
      resolve(Number.isFinite(val) && val > 0 ? val : 0);
    };
    const timer = window.setTimeout(() => done(0), 4000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(audio.duration);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      done(0);
    };
    audio.src = url;
  });
}

// LRC lyrics parser

const LRC_TIME_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_OFFSET_REGEX = /^\[offset:([+-]?\d+)\]$/i;

export function parseLrc(raw: string): LyricLine[] {
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const result: LyricLine[] = [];
  let offsetSec = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    const offsetMatch = trimmed.match(LRC_OFFSET_REGEX);
    if (offsetMatch) {
      offsetSec = parseInt(offsetMatch[1], 10) / 1000;
      continue;
    }

    const matches = Array.from(line.matchAll(LRC_TIME_REGEX));
    if (matches.length === 0) continue;
    const text = line.replace(LRC_TIME_REGEX, '').trim();
    for (const m of matches) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      const fracRaw = m[3] ?? '0';
      const frac =
        fracRaw.length === 1
          ? parseInt(fracRaw, 10) / 10
          : fracRaw.length === 2
            ? parseInt(fracRaw, 10) / 100
            : parseInt(fracRaw, 10) / 1000;
      const time = mins * 60 + secs + frac;
      result.push({ time, text: text || '♪' });
    }
  }

  if (offsetSec !== 0) {
    for (const item of result) {
      item.time = Math.max(0, item.time + offsetSec);
    }
  }

  result.sort((a, b) => a.time - b.time);
  return result;
}

// Dominant color extraction via Canvas API

export function extractDominantColor(imageUrl: string): Promise<DominantColor> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_ACCENT);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          const sat = max === 0 ? 0 : (max - min) / max;

          // Favor vibrant mid-tone pixels over pure black/white backgrounds
          if (lum < 22 || lum > 235) continue;
          const weight = 0.2 + sat * 2.5;
          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          weightSum += weight;
        }

        if (weightSum === 0) {
          resolve(DEFAULT_ACCENT);
          return;
        }

        let r = Math.round(rSum / weightSum);
        let g = Math.round(gSum / weightSum);
        let b = Math.round(bSum / weightSum);

        // Keep accent readable (>= 4.5:1) on dark matte chassis
        const peak = Math.max(r, g, b);
        if (peak < 160 && peak > 0) {
          const scale = 180 / peak;
          r = Math.min(255, Math.round(r * scale));
          g = Math.min(255, Math.round(g * scale));
          b = Math.min(255, Math.round(b * scale));
        }

        resolve({ r, g, b });
      } catch {
        resolve(DEFAULT_ACCENT);
      }
    };
    img.onerror = () => resolve(DEFAULT_ACCENT);
    img.src = imageUrl;
  });
}

// M3U8 exporter

function sanitizeM3uField(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function buildM3U8Content(
  name: string,
  tracks: Pick<Track, 'duration' | 'artist' | 'title' | 'fileName'>[]
): string {
  const lines: string[] = ['#EXTM3U', `#PLAYLIST:${sanitizeM3uField(name)}`];
  for (const t of tracks) {
    const dur = Math.round(t.duration || 0);
    lines.push(`#EXTINF:${dur},${sanitizeM3uField(t.artist)} - ${sanitizeM3uField(t.title)}`);
    lines.push(sanitizeM3uField(t.fileName));
  }
  return lines.join('\r\n') + '\r\n';
}

export function exportPlaylistToM3U8(name: string, tracks: Track[]): void {
  const content = buildM3U8Content(name, tracks);
  const blob = new Blob([content], { type: 'application/vnd.apple.mpegurl;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = sanitizeM3uField(name).replace(/[<>:"/\\|?*]+/g, '_') || 'playlist';
  a.href = url;
  a.download = `${safeName}.m3u8`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Drag-and-drop recursive file/folder scanner

interface FsEntry {
  isFile: boolean;
  isDirectory: boolean;
  file?: (cb: (f: File) => void, err?: () => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: FsEntry[]) => void, err?: () => void) => void;
  };
}

async function readEntry(entry: FsEntry, out: File[]): Promise<void> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File | null>((resolve) => {
      entry.file!((f) => resolve(f), () => resolve(null));
    });
    if (file) out.push(file);
    return;
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const readBatch = (): Promise<FsEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries((entries) => resolve(entries), () => resolve([]));
      });
    let batch = await readBatch();
    while (batch.length > 0) {
      for (const child of batch) {
        await readEntry(child, out);
      }
      batch = await readBatch();
    }
  }
}

export async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) =>
      (item as unknown as { webkitGetAsEntry?: () => FsEntry | null }).webkitGetAsEntry?.()
    )
    .filter((e): e is FsEntry => Boolean(e));

  if (entries.length > 0) {
    const collected: File[] = [];
    for (const entry of entries) {
      await readEntry(entry, collected);
    }
    return collected;
  }

  return Array.from(dataTransfer.files || []);
}
