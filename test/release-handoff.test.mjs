import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReleaseHandoffAudit } from '../release-handoff.mjs';
import app from '../worker.mjs';

const hash = 'a'.repeat(64);
const manifest = { files: [{ path: 'media/final.mov', size: 42, sha256: hash }] };
const caption = { filename: 'en.vtt', content: 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHello there\n' };

test('release handoff audit verifies identical manifests and packages caption evidence into PNGSpeak', async () => {
  const result = await buildReleaseHandoffAudit({ expected: manifest, received: structuredClone(manifest), captions: [caption] });
  assert.equal(result.verified, true);
  assert.equal(result.handoffOk, true);
  assert.equal(result.evidence.captions.totalCueCount, 1);
  assert.equal(result.evidence.integrity.captionSha256['en.vtt'].length, 64);
  assert.equal(result.capsule.carrier.roundTripVerified, true);
  assert.match(result.capsule.loaf.text, /^SHA256\(-\)=/);
});

test('release handoff audit reports changed and missing assets and rejects invalid captions', async () => {
  const result = await buildReleaseHandoffAudit({ expected: manifest, received: { files: [] } });
  assert.equal(result.handoffOk, false);
  assert.deepEqual(result.evidence.handoff.missing, ['media/final.mov']);
  await assert.rejects(buildReleaseHandoffAudit({ expected: manifest, received: manifest, captions: [{ filename: 'en.vtt', content: 'not WebVTT' }] }), /WEBVTT/);
});

test('release handoff audit does not hide duplicate manifest paths during normalization', async () => {
  const duplicate = { files: [manifest.files[0], manifest.files[0]] };
  const result = await buildReleaseHandoffAudit({ expected: duplicate, received: manifest });
  assert.equal(result.handoffOk, false);
  assert.deepEqual(result.evidence.handoff.manifestIssues.expected, [{ path: 'media/final.mov', reason: 'duplicate-path-entry' }]);
});

test('REST route exposes the integrated handoff audit', async () => {
  const response = await app.request('/v1/release-handoff-audit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expected: manifest, received: manifest, captions: [caption] }) }, {});
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.handoffOk, true);
  assert.equal(result.capsule.carrier.roundTripVerified, true);
  const spec = await (await app.request('/openapi.json')).json();
  assert.ok(spec.paths['/v1/release-handoff-audit']);
});
