import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker.mjs';
import { handleMcp } from '../mcp-server.mjs';
import { landingPage } from '../landing-page.mjs';
import { buildWebLaunchAudit, previewWebLaunchAudit } from '../web-launch-audit.mjs';

const capture = (url, title, html, overrides = {}) => ({
  url, title, description: `${title} description`, canonicalUrl: url,
  socialTags: { 'og:title': title, 'og:description': `${title} description`, 'og:image': `${url}card.png`, 'og:url': url, 'twitter:card': 'summary_large_image' },
  headings: [title], links: [{ url: `${url}docs` }], images: [{ url: `${url}hero.png` }], media: [{ url: `${url}clip.mp4` }],
  mediaCaptionAudit: { playerCount: 1, videoCount: 1, audioCount: 0, players: [{ captions: true }], scope: 'Static markup only.' },
  archiveFiles: [{ path: 'page.html', dataBase64: btoa(html) }],
  ...overrides,
});

test('combined launch audit diffs pages and checks after-release social and media markup', async () => {
  const pages = new Map([
    ['https://example.org/v1', capture('https://example.org/v1', 'Old', '<h1>Old</h1>')],
    ['https://example.org/v2', capture('https://example.org/v2', 'New', '<h1>New</h1>')],
  ]);
  const result = await buildWebLaunchAudit({ beforeUrl: 'https://example.org/v1', afterUrl: 'https://example.org/v2' }, { pageCapture: async url => pages.get(url) });
  assert.equal(result.schema, 'loaf-web-launch-audit-v1');
  assert.equal(result.changes.titleChanged, true);
  assert.deepEqual(result.changes.headings.added, ['New']);
  assert.equal(result.socialCard.readyForReview, true);
  assert.equal(result.mediaCaption.playerCount, 1);
  assert.deepEqual(result.archiveFiles.map(file => file.path), ['report/web-launch-audit.json', 'before/page.html', 'after/page.html']);
  const preview = await previewWebLaunchAudit({ beforeUrl: 'https://example.org/v1', afterUrl: 'https://example.org/v2' }, { pageCapture: async url => pages.get(url) });
  assert.equal('archiveFiles' in preview, false);
});

test('launch audit requires both URLs and paired screenshots', async () => {
  await assert.rejects(buildWebLaunchAudit({ beforeUrl: 'https://example.org/v1' }), /beforeUrl and afterUrl are required/);
  await assert.rejects(buildWebLaunchAudit({ beforeUrl: 'https://example.org/v1', afterUrl: 'https://example.org/v2', beforeScreenshotBase64: 'YQ==' }), /must be supplied together/);
});

test('Worker advertises free preview, x402 report, Stripe checkout, and MCP launch tool', async () => {
  const env = { PAY_TO: '0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F' };
  const preview = await app.request('/v1/web/launch-preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ beforeUrl: 'http://127.0.0.1/', afterUrl: 'https://example.org/' }) }, env);
  assert.equal(preview.status, 400);
  const paid = await app.request('/v1/web/launch-audit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ beforeUrl: 'https://example.org/v1', afterUrl: 'https://example.org/v2' }) }, env);
  assert.equal(paid.status, 402);
  assert.ok(paid.headers.has('payment-required'));
  const spec = await (await app.request('/openapi.json', {}, env)).json();
  assert.equal(spec.info.version, '0.28.0');
  assert.ok(spec.paths['/v1/web/launch-preview']);
  assert.ok(spec.paths['/v1/web/launch-audit']);
  assert.ok(spec.paths['/v1/web/launch-stripe-checkout']);
  const checkout = await app.request('/v1/web/launch-stripe-checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ beforeUrl: 'https://example.org/v1', afterUrl: 'https://example.org/v2' }) }, {});
  assert.equal(checkout.status, 503);
  assert.match((await checkout.json()).error, /Stripe checkout is not configured/);
  const homepage = landingPage();
  assert.match(homepage, /Review a website launch/);
  assert.match(homepage, /\/v1\/web\/launch-stripe-checkout/);
  assert.match(homepage, /id="launchCheckout" class="secondary" disabled/);
  const mcp = await handleMcp(new Request('https://media.example/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) }), env, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(mcp.status, 200);
  const responseBody = await mcp.text();
  assert.match(responseBody, /preview_web_launch_audit/);
});
