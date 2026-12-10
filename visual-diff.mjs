import { createHash } from 'node:crypto';

const PNG_SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
export const VISUAL_DIFF_LIMITS = {
  maxImageBytes: 96 * 1024,
  maxTotalBytes: 160 * 1024,
  previewTotalBytes: 64 * 1024,
  maxPixels: 4_000_000,
  previewMaxPixels: 1_000_000,
  maxTiles: 256,
  tileSize: 32,
};

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let i = 0; i < 8; i++) value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[n] = value >>> 0;
  }
  return table;
})();
const crc32 = bytes => {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
};
const concat = (...arrays) => {
  const output = new Uint8Array(arrays.reduce((sum, value) => sum + value.length, 0));
  let offset = 0;
  for (const value of arrays) { output.set(value, offset); offset += value.length; }
  return output;
};
const read32 = (bytes, at) => ((bytes[at] * 0x1000000) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3]) >>> 0;
const base64Bytes = (value, name) => {
  if (typeof value !== 'string' || value.length > VISUAL_DIFF_LIMITS.maxImageBytes * 1.4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error(`${name} must be valid base64 PNG data within the image limit.`);
  const binary = atob(value);
  if (!binary.length || binary.length > VISUAL_DIFF_LIMITS.maxImageBytes) throw new Error(`${name} must be between 1 byte and ${VISUAL_DIFF_LIMITS.maxImageBytes} bytes.`);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const toBase64 = bytes => {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
};

async function inflate(bytes, expectedLength) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const parts = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > expectedLength) { await reader.cancel(); throw new Error('PNG image expands beyond its declared dimensions.'); }
    parts.push(value);
  }
  if (size !== expectedLength) throw new Error('PNG pixel data length does not match its declared dimensions.');
  return concat(...parts);
}

async function decodePng(bytes, label, maxPixels) {
  if (bytes.length < 45 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) throw new Error(`${label} must be a PNG image.`);
  let offset = 8, width = 0, height = 0, bitDepth = 0, colorType = -1, interlace = 0, sawHeader = false, sawEnd = false, transparency = null;
  const idats = [];
  while (offset + 12 <= bytes.length) {
    const length = read32(bytes, offset);
    if (length > bytes.length - offset - 12) throw new Error(`${label} contains an invalid PNG chunk length.`);
    const kindBytes = bytes.subarray(offset + 4, offset + 8);
    const kind = new TextDecoder().decode(kindBytes);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (crc32(concat(kindBytes, data)) !== read32(bytes, offset + 8 + length)) throw new Error(`${label} PNG ${kind} checksum is invalid.`);
    if (kind === 'IHDR') {
      if (sawHeader || length !== 13) throw new Error(`${label} has an invalid PNG header.`);
      width = read32(data, 0); height = read32(data, 4); bitDepth = data[8]; colorType = data[9]; interlace = data[12]; sawHeader = true;
      if (!width || !height || width * height > maxPixels) throw new Error(`${label} exceeds the ${maxPixels}-pixel comparison limit.`);
      if (bitDepth !== 8 || ![2, 6].includes(colorType) || data[10] !== 0 || data[11] !== 0 || interlace !== 0) throw new Error(`${label} must use non-interlaced 8-bit RGB or RGBA PNG encoding.`);
    } else if (kind === 'IDAT') {
      if (!sawHeader || sawEnd) throw new Error(`${label} has PNG image data in an invalid position.`);
      idats.push(data);
    } else if (kind === 'tRNS') {
      if (colorType !== 2 || length !== 6) throw new Error(`${label} uses an unsupported PNG transparency extension.`);
      transparency = [data[1], data[3], data[5]];
    } else if (kind === 'IEND') {
      if (length !== 0 || !idats.length) throw new Error(`${label} has an invalid PNG end marker.`);
      sawEnd = true; offset += length + 12; break;
    } else if (kind.charCodeAt(0) >= 65 && kind.charCodeAt(0) <= 90 && !['PLTE'].includes(kind)) {
      throw new Error(`${label} uses unsupported critical PNG chunk ${kind}.`);
    }
    offset += length + 12;
  }
  if (!sawEnd || offset !== bytes.length) throw new Error(`${label} is truncated or has trailing PNG data.`);
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = await inflate(concat(...idats), height * (stride + 1));
  const samples = new Uint8Array(height * stride);
  let cursor = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[cursor++];
    if (filter > 4) throw new Error(`${label} uses unsupported PNG row filter ${filter}.`);
    const row = raw.subarray(cursor, cursor + stride); cursor += stride;
    const prior = y ? samples.subarray((y - 1) * stride, y * stride) : null;
    const current = samples.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? current[x - channels] : 0;
      const up = prior ? prior[x] : 0;
      const upperLeft = prior && x >= channels ? prior[x - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upperLeft;
        const leftDistance = Math.abs(p - left), upDistance = Math.abs(p - up), diagonalDistance = Math.abs(p - upperLeft);
        predictor = leftDistance <= upDistance && leftDistance <= diagonalDistance ? left : upDistance <= diagonalDistance ? up : upperLeft;
      }
      current[x] = (row[x] + predictor) & 255;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let source = 0, target = 0; source < samples.length; source += channels, target += 4) {
    rgba[target] = samples[source]; rgba[target + 1] = samples[source + 1]; rgba[target + 2] = samples[source + 2]; rgba[target + 3] = channels === 4 ? samples[source + 3] : transparency && samples[source] === transparency[0] && samples[source + 1] === transparency[1] && samples[source + 2] === transparency[2] ? 0 : 255;
  }
  return { width, height, rgba };
}

export async function buildVisualDiff(input, { preview = false } = {}) {
  const before = base64Bytes(input?.beforeBase64, 'beforeBase64');
  const after = base64Bytes(input?.afterBase64, 'afterBase64');
  const totalBytes = before.length + after.length;
  const maxBytes = preview ? VISUAL_DIFF_LIMITS.previewTotalBytes : VISUAL_DIFF_LIMITS.maxTotalBytes;
  if (totalBytes > maxBytes) throw new Error(`Images exceed the ${maxBytes}-byte ${preview ? 'preview' : 'paid report'} limit.`);
  const maxPixels = preview ? VISUAL_DIFF_LIMITS.previewMaxPixels : VISUAL_DIFF_LIMITS.maxPixels;
  const a = await decodePng(before, 'beforeBase64', maxPixels);
  const b = await decodePng(after, 'afterBase64', maxPixels);
  if (a.width !== b.width || a.height !== b.height) throw new Error('Before and after PNG images must have identical dimensions.');
  const threshold = input.threshold ?? 16;
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 255) throw new Error('threshold must be an integer from 0 through 255.');
  const tiles = new Map();
  let changedPixels = 0, totalDelta = 0, maxDelta = 0, minX = a.width, minY = a.height, maxX = -1, maxY = -1;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const p = (y * a.width + x) * 4;
    const delta = Math.max(Math.abs(a.rgba[p] - b.rgba[p]), Math.abs(a.rgba[p + 1] - b.rgba[p + 1]), Math.abs(a.rgba[p + 2] - b.rgba[p + 2]), Math.abs(a.rgba[p + 3] - b.rgba[p + 3]));
    if (delta <= threshold) continue;
    changedPixels++; totalDelta += delta; maxDelta = Math.max(maxDelta, delta);
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    const tileX = Math.floor(x / VISUAL_DIFF_LIMITS.tileSize), tileY = Math.floor(y / VISUAL_DIFF_LIMITS.tileSize), key = `${tileX},${tileY}`;
    tiles.set(key, (tiles.get(key) || 0) + 1);
  }
  if (tiles.size > VISUAL_DIFF_LIMITS.maxTiles) throw new Error('Image creates too many change tiles for a bounded report.');
  const pixelCount = a.width * a.height;
  const sortedTiles = [...tiles].map(([key, count]) => { const [x, y] = key.split(',').map(Number); return { x, y, changedPixels: count }; }).sort((left, right) => right.changedPixels - left.changedPixels || left.y - right.y || left.x - right.x);
  const report = {
    schema: 'gptenv.visual-diff.v1',
    title: typeof input.title === 'string' && input.title.trim() ? input.title.trim().slice(0, 120) : 'Screenshot comparison',
    dimensions: { width: a.width, height: a.height },
    threshold,
    changedPixels,
    totalPixels: pixelCount,
    changedPercent: Number((changedPixels * 100 / pixelCount).toFixed(4)),
    meanChangedChannelDelta: changedPixels ? Number((totalDelta / changedPixels).toFixed(2)) : 0,
    maxChannelDelta: maxDelta,
    changedBounds: changedPixels ? { left: minX, top: minY, right: maxX, bottom: maxY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
    changedTileCount: sortedTiles.length,
    changedTiles: sortedTiles.slice(0, VISUAL_DIFF_LIMITS.maxTiles),
    changedTilesTruncated: sortedTiles.length > VISUAL_DIFF_LIMITS.maxTiles,
    sources: { before: { bytes: before.length, sha256: sha256(before) }, after: { bytes: after.length, sha256: sha256(after) } },
    notes: ['Deterministic pixel comparison of caller-supplied PNG screenshots. No browser is launched and no files are retained.', 'Changed pixels are those whose largest RGBA channel difference is greater than the threshold.', 'This is a pixel-difference report; it does not determine whether a change is important or a defect.'],
  };
  const binaryReport = new TextEncoder().encode(JSON.stringify(report, null, 2));
  const archiveFiles = [
    { path: 'screenshots/before.png', dataBase64: toBase64(before) },
    { path: 'screenshots/after.png', dataBase64: toBase64(after) },
    { path: 'report/visual-diff.json', dataBase64: toBase64(binaryReport) },
  ];
  return { report, archiveFiles };
}
