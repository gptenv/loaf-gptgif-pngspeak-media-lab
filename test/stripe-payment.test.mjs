import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createStripeCheckout, getStripeReport, handleStripeWebhook, verifyStripeSignature } from '../stripe-payment.mjs';

function memoryKv() {
  const values = new Map();
  return {
    values,
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); },
  };
}

function stripeRequest(event, secret, timestamp = 1_800_000_000) {
  const body = JSON.stringify(event);
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return new Request('https://media.example/v1/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': `t=${timestamp},v1=${signature}` },
    body,
  });
}

test('Stripe signature verifier checks HMAC and rejects stale timestamps', async () => {
  const secret = 'whsec_test';
  const body = '{"id":"evt_1"}';
  const timestamp = 1_800_000_000;
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  assert.equal(await verifyStripeSignature(body, `t=${timestamp},v1=${signature}`, secret, timestamp), true);
  assert.equal(await verifyStripeSignature(body, `t=${timestamp},v1=${signature}`, secret, timestamp + 301), false);
  assert.equal(await verifyStripeSignature(`${body} `, `t=${timestamp},v1=${signature}`, secret, timestamp), false);
});

test('Checkout creates a linked five-cent report order and removes pending orders on Stripe failure', async (t) => {
  const kv = memoryKv();
  const env = { STRIPE_SECRET_KEY: 'sk_test', STRIPE_WEBHOOK_SECRET: 'whsec_test', PAYMENT_RECEIPTS: kv };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, init) => {
    const fields = new URLSearchParams(init.body);
    assert.equal(fields.get('line_items[0][price_data][unit_amount]'), '5');
    assert.equal(fields.get('payment_method_types'), null);
    assert.equal(fields.get('metadata[product]'), 'loaf-gptgif-pngspeak-media-lab');
    assert.equal(new URL(fields.get('success_url')).pathname, '/v1/stripe-report');
    return Response.json({ id: 'cs_test_1', url: 'https://checkout.stripe.test/cs_test_1' });
  };
  const report = { formats: ['loaf'], inputBytes: 1200 };
  const response = await createStripeCheckout(env, new Request('https://media.example/v1/stripe-checkout'), report);
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.match(result.orderId, /^[a-f0-9]{32}$/);
  assert.equal(result.url, 'https://checkout.stripe.test/cs_test_1');
  assert.equal(new URL(result.reportUrl).searchParams.get('order_id'), result.orderId);
  assert.equal(JSON.parse(await kv.get(`stripe:order:${result.orderId}`)).status, 'pending');

  globalThis.fetch = async () => new Response('no', { status: 500 });
  const failed = await createStripeCheckout(env, new Request('https://media.example/v1/stripe-checkout'), report);
  assert.equal(failed.status, 502);
  assert.equal(kv.values.size, 1);
});

test('Stripe checkout supports a configured product-specific visual report price', async (t) => {
  const kv = memoryKv();
  const env = { STRIPE_SECRET_KEY:'sk_test', STRIPE_WEBHOOK_SECRET:'whsec_test', PAYMENT_RECEIPTS:kv };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, init) => {
    const fields = new URLSearchParams(init.body);
    assert.equal(fields.get('line_items[0][price_data][unit_amount]'), '10');
    assert.equal(fields.get('line_items[0][price_data][product_data][name]'), 'LoaF Screenshot Visual Diff Report');
    assert.match(init.headers['Idempotency-Key'], /^loaf-visual-diff-/);
    return Response.json({ id:'cs_visual', url:'https://checkout.stripe.test/cs_visual' });
  };
  const response = await createStripeCheckout(env, new Request('https://media.example/v1/visual-diff-stripe-checkout'), { schema:'visual-diff-test' }, { priceCents:10, productName:'LoaF Screenshot Visual Diff Report', idempotencyPrefix:'loaf-visual-diff' });
  assert.equal(response.status, 200);
  const checkout = await response.json();
  assert.equal(JSON.parse(await kv.get(`stripe:order:${checkout.orderId}`)).report.schema, 'visual-diff-test');
  const event = { id:'evt_visual_paid', type:'checkout.session.completed', data:{ object:{ id:'cs_visual', mode:'payment', currency:'usd', amount_total:10, payment_status:'paid', metadata:{ product:'loaf-gptgif-pngspeak-media-lab', order_id:checkout.orderId } } } };
  const webhook = await handleStripeWebhook(env, stripeRequest(event, env.STRIPE_WEBHOOK_SECRET), 1_800_000_000);
  assert.equal(webhook.status, 200);
  assert.equal(JSON.parse(await kv.get(`stripe:order:${checkout.orderId}`)).status, 'paid');
  assert.deepEqual((await (await getStripeReport(env, checkout.orderId)).json()).report, { schema:'visual-diff-test' });
});

test('Only a valid paid product webhook releases its stored report, with replay-safe receipt state', async () => {
  const kv = memoryKv();
  const env = { STRIPE_WEBHOOK_SECRET: 'whsec_test', PAYMENT_RECEIPTS: kv };
  const orderId = 'a'.repeat(32);
  const orderKey = `stripe:order:${orderId}`;
  await kv.put(orderKey, JSON.stringify({ status: 'pending', report: { recommendation: 'LoaF' } }));
  const event = {
    id: 'evt_paid_1',
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_1', mode: 'payment', currency: 'usd', amount_total: 5, payment_status: 'paid', metadata: { product: 'loaf-gptgif-pngspeak-media-lab', order_id: orderId } } },
  };
  const response = await handleStripeWebhook(env, stripeRequest(event, env.STRIPE_WEBHOOK_SECRET), 1_800_000_000);
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(await kv.get(orderKey)).status, 'paid');
  const report = await getStripeReport(env, orderId);
  assert.equal(report.status, 200);
  assert.deepEqual((await report.json()).report, { recommendation: 'LoaF' });

  const duplicate = await handleStripeWebhook(env, stripeRequest(event, env.STRIPE_WEBHOOK_SECRET), 1_800_000_000);
  assert.equal((await duplicate.json()).duplicate, true);
});

test('Webhook rejects invalid signatures, mismatched prices, and unknown orders', async () => {
  const kv = memoryKv();
  const env = { STRIPE_WEBHOOK_SECRET: 'whsec_test', PAYMENT_RECEIPTS: kv };
  const baseEvent = {
    id: 'evt_paid_2',
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_2', mode: 'payment', currency: 'usd', amount_total: 500, payment_status: 'paid', metadata: { product: 'loaf-gptgif-pngspeak-media-lab', order_id: 'b'.repeat(32) } } },
  };
  const response = await handleStripeWebhook(env, stripeRequest(baseEvent, env.STRIPE_WEBHOOK_SECRET), 1_800_000_000);
  assert.equal(response.status, 500);
  const invalidSignature = await handleStripeWebhook(env, new Request('https://media.example/v1/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': 't=1800000000,v1=00' }, body: JSON.stringify(baseEvent) }), 1_800_000_000);
  assert.equal(invalidSignature.status, 400);
  const missing = await getStripeReport(env, 'c'.repeat(32));
  assert.equal(missing.status, 404);
});

test('Pending checkout and failed async payment never return the report', async () => {
  const kv = memoryKv();
  const env = { STRIPE_WEBHOOK_SECRET: 'whsec_test', PAYMENT_RECEIPTS: kv };
  const orderId = 'd'.repeat(32);
  await kv.put(`stripe:order:${orderId}`, JSON.stringify({ status: 'pending', report: { private: true } }));
  assert.equal((await getStripeReport(env, orderId)).status, 202);
  const event = {
    id: 'evt_failed_1',
    type: 'checkout.session.async_payment_failed',
    data: { object: { id: 'cs_test_failed', mode: 'payment', metadata: { product: 'loaf-gptgif-pngspeak-media-lab', order_id: orderId } } },
  };
  await handleStripeWebhook(env, stripeRequest(event, env.STRIPE_WEBHOOK_SECRET), 1_800_000_000);
  assert.equal((await getStripeReport(env, orderId)).status, 402);
});
