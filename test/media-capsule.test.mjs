import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker.mjs';
import { buildVerifiedMediaCapsule } from '../media-capsule.mjs';

const payload = Buffer.from('a synthetic production handoff asset\n');
const files = [{ path: 'project/notes.txt', dataBase64: payload.toString('base64') }];

test('verified media capsule bundles, manifests, and round-trip verifies PNGSpeak carriers', async () => {
  const result = await buildVerifiedMediaCapsule({ title: 'Synthetic handoff', files, format: 'pngspeak' });
  assert.equal(result.verified, true);
  assert.equal(result.fileCount, 1);
  assert.equal(result.manifest.files[0].path, 'project/notes.txt');
  assert.equal(result.manifest.files[0].sha256.length, 64);
  assert.equal(result.loaf.checksumValid, true);
  assert.equal(result.carrier.roundTripVerified, true);
  assert.equal(result.carrier.totalShards, result.carrier.shards.length);
  assert.ok(result.carrier.shards.every(shard => shard.dataBase64.length > 0));
});

test('verified media capsule uses exact gptgif carrier when the archive fits', async () => {
  const result = await buildVerifiedMediaCapsule({ files, format: 'gptgif' });
  assert.equal(result.verified, true);
  assert.equal(result.carrier.format, 'gptgif');
  assert.equal(result.carrier.shards.length, 1);
  assert.equal(result.carrier.shards[0].mimeType, 'image/gif');
});

test('verified media capsule rejects invalid carrier, reserved manifest path, and invalid bundle paths', async () => {
  await assert.rejects(buildVerifiedMediaCapsule({ files, format: 'jpeg' }), /pngspeak or gptgif/);
  await assert.rejects(buildVerifiedMediaCapsule({ files: [{ path: 'capsule/manifest.json', dataBase64: '' }] }), /reserved/);
  await assert.rejects(buildVerifiedMediaCapsule({ files: [{ path: '../escape.txt', dataBase64: '' }] }), /safe relative paths/);
});

test('Worker exposes the verified media capsule route and OpenAPI entry', async () => {
  const response = await app.request('/v1/media-capsule', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ files, format: 'pngspeak' }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.verified, true);
  const spec = await (await app.request('/openapi.json')).json();
  assert.equal(spec.info.version, '0.27.12');
  assert.ok(spec.paths['/v1/media-capsule']);
});
