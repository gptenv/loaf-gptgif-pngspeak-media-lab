import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeLoafText, encodeGptgifBase64, encodeLoafBundle, encodePngspeakBase64 } from '../binary-formats.mjs';
import { buildVisualDiff, VISUAL_DIFF_LIMITS } from '../visual-diff.mjs';
import app from '../worker.mjs';

const png = async rgba => Buffer.from((await encodePngspeakBase64(Buffer.from(rgba).toString('base64'))).bytes).toString('base64');
const env = { PAY_TO:'0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F', PAYMENT_NETWORK:'eip155:8453', PRICE_USDC:'100000' };

test('visual diff reports changed pixel count, bounds, tiles and source hashes', async () => {
  const beforeBase64 = await png([0,0,0,255]);
  const afterBase64 = await png([255,0,0,255]);
  const result = await buildVisualDiff({ beforeBase64, afterBase64 });
  assert.equal(result.report.dimensions.width, 1);
  assert.equal(result.report.changedPixels, 1);
  assert.equal(result.report.changedPercent, 100);
  assert.equal(result.report.changedBounds.width, 1);
  assert.deepEqual(result.report.changedTiles, [{ x:0, y:0, changedPixels:1 }]);
  assert.notEqual(result.report.sources.before.sha256, result.report.sources.after.sha256);
  assert.equal(result.archiveFiles.length, 3);
  const bundle = await encodeLoafBundle(result.archiveFiles);
  const decoded = await decodeLoafText(bundle.text);
  assert.equal(decoded.checksumValid, true);
  assert.deepEqual(decoded.files.map(file => file.path).sort(), ['report/visual-diff.json','screenshots/after.png','screenshots/before.png']);
  const gif = await encodeGptgifBase64(Buffer.from(JSON.stringify({ changedPixels:result.report.changedPixels })).toString('base64'));
  assert.equal(gif.mimeType, 'image/gif');
});

test('visual diff honors thresholds and reports unchanged captures', async () => {
  const beforeBase64 = await png([30,30,30,255]);
  const afterBase64 = await png([40,30,30,255]);
  const result = await buildVisualDiff({ beforeBase64, afterBase64, threshold:10 });
  assert.equal(result.report.changedPixels, 0);
  assert.equal(result.report.changedBounds, null);
  assert.equal(result.report.meanChangedChannelDelta, 0);
});

test('visual diff rejects invalid image bytes, mismatched dimensions and unsafe sizes', async () => {
  const one = await png([1,2,3,255]);
  const two = await png([1,2,3,255,4,5,6,255]);
  await assert.rejects(() => buildVisualDiff({ beforeBase64:Buffer.from('not png').toString('base64'), afterBase64:one }), /PNG image/);
  await assert.rejects(() => buildVisualDiff({ beforeBase64:one, afterBase64:two }), /identical dimensions/);
  await assert.rejects(() => buildVisualDiff({ beforeBase64:one, afterBase64:one, threshold:256 }), /threshold/);
  assert.equal(VISUAL_DIFF_LIMITS.maxPixels, 4_000_000);
});

test('Worker exposes a free visual-diff preview and paid x402 endpoint', async () => {
  const beforeBase64 = await png([0,0,0,255]);
  const afterBase64 = await png([255,255,255,255]);
  let response = await app.request('/v1/visual-diff-preview', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ beforeBase64, afterBase64 }) }, env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).changedPixels, 1);
  response = await app.request('/v1/visual-diff', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ beforeBase64, afterBase64 }) }, env);
  assert.equal(response.status, 402);
  assert.ok(response.headers.has('payment-required'));
  response = await app.request('/v1/visual-diff-limits', {}, env);
  assert.equal((await response.json()).previewTotalBytes, 65536);
});
