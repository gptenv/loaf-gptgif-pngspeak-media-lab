import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWebReleaseDiff } from '../web-release-diff.mjs';
import app from '../worker.mjs';

const page = (url, title, headings, links, images, media, html) => ({
  url, title, description: `${title} description`, headings, links: links.map(url => ({ url })),
  images: images.map(url => ({ url })), media: media.map(url => ({ url })),
  archiveFiles: [{ path: 'page.html', dataBase64: btoa(html) }],
});

test('compares text structure and declared assets and keeps both exact source pages', async () => {
  const captures = new Map([
    ['https://example.org/v1', page('https://example.org/v1', 'Old', ['Intro', 'Old section'], ['https://example.org/a'], ['https://example.org/old.png'], ['https://example.org/old.vtt'], '<h1>Old</h1>')],
    ['https://example.org/v2', page('https://example.org/v2', 'New', ['Intro', 'New section'], ['https://example.org/b'], ['https://example.org/new.png'], ['https://example.org/new.vtt'], '<h1>New</h1>')],
  ]);
  const result = await buildWebReleaseDiff({ beforeUrl: 'https://example.org/v1', afterUrl: 'https://example.org/v2' }, { pageCapture: async url => captures.get(url) });
  assert.equal(result.changes.titleChanged, true);
  assert.deepEqual(result.changes.headings.added, ['New section']);
  assert.deepEqual(result.changes.headings.removed, ['Old section']);
  assert.deepEqual(result.changes.links.added, ['https://example.org/b']);
  assert.deepEqual(result.changes.images.removed, ['https://example.org/old.png']);
  assert.equal(result.archiveFiles.length, 3);
  assert.equal(atob(result.archiveFiles.find(file => file.path === 'report/web-release-diff.json').dataBase64).includes('"titleChanged": true'), true);
  assert.equal(result.archiveFiles.find(file => file.path === 'before/page.html').dataBase64, btoa('<h1>Old</h1>'));
});

test('requires both release URLs', async () => {
  await assert.rejects(buildWebReleaseDiff({ beforeUrl: 'https://example.org/v1' }), /beforeUrl and afterUrl are required/);
});

test('Worker exposes a free preview and paid x402 evidence route', async () => {
  const env = { PAY_TO: '0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F' };
  const bad = await app.request('/v1/web/release-diff-preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ beforeUrl: 'https://example.org/v1' }) }, env);
  assert.equal(bad.status, 400);
  const paid = await app.request('/v1/web/release-diff', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ beforeUrl: 'https://example.org/v1', afterUrl: 'https://example.org/v2' }) }, env);
  assert.equal(paid.status, 402);
  assert.ok(paid.headers.has('payment-required'));
  const spec = await (await app.request('/openapi.json', {}, env)).json();
  assert.equal(spec.info.version, '0.27.11');
  assert.ok(spec.paths['/v1/web/release-diff-preview']);
  assert.ok(spec.paths['/v1/web/release-diff']);
});
