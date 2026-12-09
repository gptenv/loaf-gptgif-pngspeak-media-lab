import {
  bytesToBase64,
  decodeLoafText,
  decodeLoafVisualShards,
  encodeLoafBundle,
  encodeLoafVisualShards,
} from './binary-formats.mjs';

const sha256 = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map(value => value.toString(16).padStart(2, '0')).join('');
const MAX_BUNDLE_BYTES = 256 * 1024;

/** Build a LoaF delivery with a checksummed manifest and a round-trip-verified visual carrier set. */
export async function buildVerifiedMediaCapsule({ files, format = 'pngspeak', title = 'Media capsule' } = {}) {
  if (!Array.isArray(files) || files.length < 1 || files.length > 99) {
    throw new Error('Provide 1 to 99 media files; one additional LoaF entry is reserved for the manifest.');
  }
  if (format !== 'pngspeak' && format !== 'gptgif') throw new Error('format must be pngspeak or gptgif.');
  if (typeof title !== 'string' || title.length > 120) throw new Error('title must be 120 characters or fewer.');
  if (files.some(file => file?.path === 'capsule/manifest.json')) throw new Error('capsule/manifest.json is reserved for the generated integrity manifest.');

  const sourceManifest = [];
  let sourceBytes = 0;
  for (const file of files) {
    if (typeof file?.path !== 'string' || typeof file?.dataBase64 !== 'string' || file.dataBase64.length > 360_000
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.dataBase64)) {
      throw new Error('Every file must include a relative path and base64 data.');
    }
    const binary = atob(file.dataBase64);
    const bytes = Uint8Array.from(binary, value => value.charCodeAt(0));
    sourceBytes += bytes.length;
    if (sourceBytes > MAX_BUNDLE_BYTES) throw new Error(`Media files exceed the ${MAX_BUNDLE_BYTES}-byte LoaF bundle limit before the generated manifest.`);
    sourceManifest.push({ path: file.path, bytes: bytes.length, sha256: await sha256(bytes) });
  }
  const manifest = {
    schema: 'gptenv-media-capsule-v1',
    title,
    createdAt: new Date().toISOString(),
    carrier: format,
    files: sourceManifest,
    verification: 'Each file hash is checked after LoaF decode; the complete LoaF text is checked after visual shard decode.',
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
  const loaf = await encodeLoafBundle([...files, { path: 'capsule/manifest.json', dataBase64: bytesToBase64(manifestBytes) }]);
  const archive = await decodeLoafText(loaf.text);
  const decodedSources = new Map(archive.files.map(file => [file.path, file]));
  for (const expected of sourceManifest) {
    const actual = decodedSources.get(expected.path);
    if (!actual || actual.sourceBytes !== expected.bytes || actual.sha256 !== expected.sha256) {
      throw new Error(`LoaF verification failed for ${expected.path}.`);
    }
  }
  const manifestEntry = decodedSources.get('capsule/manifest.json');
  if (!manifestEntry || manifestEntry.sha256 !== await sha256(manifestBytes)) throw new Error('Generated manifest failed LoaF verification.');

  if (format === 'gptgif' && new TextEncoder().encode(loaf.text).length > 7600) {
    throw new Error('This capsule needs more than one gptgif carrier; choose PNGSpeak or reduce the files first.');
  }
  const visual = await encodeLoafVisualShards(loaf.text, format);
  const recovered = await decodeLoafVisualShards(visual.shards.map(({ dataBase64 }) => ({ dataBase64 })), format);
  if (recovered.content !== loaf.text || !recovered.archiveChecksumValid) throw new Error('Visual carrier round-trip verification failed.');

  return {
    schema: 'gptenv-media-capsule-result-v1',
    title,
    verified: true,
    format,
    fileCount: sourceManifest.length,
    sourceBytes,
    manifest,
    loaf: { text: loaf.text, archiveBytes: loaf.encodedBytes, sourceBytes: loaf.sourceBytes, checksumValid: archive.checksumValid },
    carrier: {
      format,
      totalShards: visual.total,
      bundleSha256: visual.bundleSha256,
      roundTripVerified: true,
      shards: visual.shards.map(({ index, total, mimeType, width, height, frames, chunkBytes, chunkSha256, dataBase64 }) => ({
        index, total, mimeType, width, height, frames, chunkBytes, chunkSha256, dataBase64,
      })),
    },
    limitations: format === 'gptgif'
      ? ['Keep each GIF unchanged; resizing, recoloring, or recompression can break exact recovery.', 'All visual carriers are verified against the generated LoaF before being returned.']
      : ['Keep each PNG unchanged; resizing, recompression, or metadata removal can break exact recovery.', 'All visual carriers are verified against the generated LoaF before being returned.'],
  };
}
