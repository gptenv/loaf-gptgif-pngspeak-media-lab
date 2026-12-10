import { test } from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker.mjs';
import { handleMcp, MCP_SERVER_VERSION } from '../mcp-server.mjs';
import { encodePngspeakBase64 } from '../binary-formats.mjs';
import { readFile } from 'node:fs/promises';

test('Stripe checkout validates report inputs and stays disabled until configured', async () => {
  const invalid = await app.request('/v1/stripe-checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ inputBytes: -1 }),
  }, {});
  assert.equal(invalid.status, 400);
  const unconfigured = await app.request('/v1/stripe-checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ inputBytes: 10_000 }),
  }, {});
  assert.equal(unconfigured.status, 503);
  const noWebhook = await app.request('/v1/stripe-checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ inputBytes: 10_000 }),
  }, { STRIPE_SECRET_KEY: 'sk_test', PAYMENT_RECEIPTS: { put: async () => {} } });
  assert.equal(noWebhook.status, 503);
});

test('Stripe report and webhook routes are documented and payment page submits the card flow', async () => {
  const spec = await (await app.request('/openapi.json')).json();
  assert.equal(spec.info.version, '0.27.13');
  assert.ok(spec.paths['/v1/stripe-checkout']);
  assert.ok(spec.paths['/v1/stripe-webhook']);
  assert.ok(spec.paths['/v1/stripe-report']);
  const payments = await (await app.request('/payments')).text();
  assert.match(payments, /stripe-form/);
  assert.match(payments, /US\$0\.05/);
  assert.match(payments, /report is released only after Stripe confirms payment/);
  assert.match(payments, /0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F/);
  assert.match(payments, /bc1q7x4n86m5u8lkekzlqjwqnx2fdjdzm0elgwuud5/);
  assert.match(payments, /jeremy@jeremycarter\.ca/);
  assert.match(payments, /not verified automatically/);
  assert.match(payments, /id="stripe-form">[\s\S]*?<button type="submit" disabled>/);
  const configured = await app.request('/payments', {}, { STRIPE_SECRET_KEY: 'sk_test', STRIPE_WEBHOOK_SECRET: 'whsec_test', PAYMENT_RECEIPTS: {} });
  assert.match(await configured.text(), /id="stripe-form">[\s\S]*?<button type="submit"\s*>/);
});

test('visual diff Stripe checkout remains unavailable without credentials and appears in OpenAPI', async () => {
  const pixelBase64 = Buffer.from([10,20,30,255]).toString('base64');
  const pngBase64 = Buffer.from((await encodePngspeakBase64(pixelBase64)).bytes).toString('base64');
  const response = await app.request('/v1/visual-diff-stripe-checkout', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({beforeBase64:pngBase64,afterBase64:pngBase64}) }, {});
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Stripe checkout is not configured/);
  const spec = await (await app.request('/openapi.json')).json();
  assert.ok(spec.paths['/v1/visual-diff-stripe-checkout']);
});

test('Stripe report route does not release unknown or pending order IDs', async () => {
  const response = await app.request(`/v1/stripe-report?order_id=${'a'.repeat(32)}`, {}, { PAYMENT_RECEIPTS: { get: async () => null } });
  assert.equal(response.status, 404);
});

test('MCP plugin exposes Checkout creation and paid report retrieval tools', async () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const request = new Request('https://media.example/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  const response = await handleMcp(request, {}, ctx);
  const text = await response.text();
  const message = JSON.parse(text.match(/data: (.+)/)[1]);
  const names = message.result.tools.map((tool) => tool.name);
  assert.ok(names.includes('create_stripe_checkout_for_media_report'));
  assert.ok(names.includes('create_stripe_checkout_for_visual_diff'));
  assert.ok(names.includes('retrieve_paid_media_transfer_report'));
  assert.ok(names.includes('retrieve_paid_visual_diff_report'));
  assert.ok(names.includes('plan_nle_project_root_remap'));
  assert.ok(names.includes('build_nle_relink_loaf_capsule'));
});

test('MCP relink capsule packages the path plan in LoaF and verifies PNGSpeak round-trip',async()=>{
 const ctx={waitUntil(){},passThroughOnException(){}};
 const response=await handleMcp(new Request('https://media.example/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:21,method:'tools/call',params:{name:'build_nle_relink_loaf_capsule',arguments:{oldRoot:'/old',newRoot:'/new',format:'pngspeak',references:[{reference:'/old/shot.mov',source:'fcpxml asset'}]}}})}),{},ctx);
 const body=await response.text(),message=JSON.parse(body.match(/data: (.+)/)[1]),result=JSON.parse(message.result.content[0].text);
 assert.equal(result.plan.changes[0].after,'/new/shot.mov');assert.equal(result.loafChecksumValid,true);assert.equal(result.archiveFiles,2);assert.equal(result.shardCount,1);assert.equal(result.visualRoundTripVerified,true);assert.ok(result.shards[0].dataBase64.length>0);
});

test('MCP NLE root remap tool returns deterministic path-only guidance',async()=>{
 const ctx={waitUntil(){},passThroughOnException(){}};
 const response=await handleMcp(new Request('https://media.example/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:20,method:'tools/call',params:{name:'plan_nle_project_root_remap',arguments:{oldRoot:'/Volumes/Old',newRoot:'/Volumes/New',references:[{reference:'/Volumes/Old/Footage/one.mov',source:'fcpxml asset'},{reference:'/Volumes/Oldish/not.mov'}]}}})}),{},ctx);
 const body=await response.text(),message=JSON.parse(body.match(/data: (.+)/)[1]),result=JSON.parse(message.result.content[0].text);
 assert.equal(result.changed,1);assert.equal(result.changes[0].after,'/Volumes/New/Footage/one.mov');assert.equal(result.unchangedOutsideRoot,1);assert.match(result.warning,/does not verify file contents/);
});

test('MCP Checkout tool fails closed until configured and report tool hides unpaid orders', async () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = async (id, name, arguments_) => handleMcp(new Request('https://media.example/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: arguments_ } }),
  }), { PAYMENT_RECEIPTS: { get: async () => null } }, ctx);
  const checkout = await call(2, 'create_stripe_checkout_for_media_report', { inputBytes: 1024 });
  assert.match(await checkout.text(), /Stripe checkout is not configured/);
  const report = await call(3, 'retrieve_paid_media_transfer_report', { orderId: 'e'.repeat(32) });
  assert.match(await report.text(), /Report not found/);
  const pixelBase64 = Buffer.from([10,20,30,255]).toString('base64');
  const pngBase64 = Buffer.from((await encodePngspeakBase64(pixelBase64)).bytes).toString('base64');
  const visualCheckout = await call(4, 'create_stripe_checkout_for_visual_diff', { beforeBase64:pngBase64, afterBase64:pngBase64 });
  assert.match(await visualCheckout.text(), /Stripe checkout is not configured/);
  const visualReport = await call(5, 'retrieve_paid_visual_diff_report', { orderId:'f'.repeat(32) });
  assert.match(await visualReport.text(), /Report not found/);
});


test('MCP server metadata version stays aligned with the package release', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(MCP_SERVER_VERSION, pkg.version);
});
