import { inspectPngspeak, planMediaTransfer, recommendContainer } from './analysis.mjs';

const PRODUCT = 'loaf-gptgif-pngspeak-media-lab';
const PRICE_CENTS = 5;
const RECEIPT_TTL_SECONDS = 3 * 24 * 60 * 60;
const SIGNATURE_TOLERANCE_SECONDS = 300;

function json(data, status = 200) {
  return Response.json(data, { status });
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
}

function safeHexEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length || left.length % 2 !== 0) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 2) {
    difference |= Number.parseInt(left.slice(index, index + 2), 16) ^ Number.parseInt(right.slice(index, index + 2), 16);
  }
  return difference === 0;
}

export function buildMediaTransferReport(data) {
  const size = Number(data.inputBytes);
  if (!Number.isSafeInteger(size) || size < 0 || size > 1_000_000_000) {
    throw new Error('inputBytes must be a non-negative integer up to 1,000,000,000.');
  }
  const transfer = planMediaTransfer({ inputBytes: size, gzipRatio: data.gzipRatio ?? 0.65 });
  transfer.formats.pngspeak = {
    ...transfer.formats.pngspeak,
    ...inspectPngspeak({ inputBytes: size, width: data.width, height: data.height, metadataPreserved: data.metadataPreserved, resized: data.resized, recompressed: data.recompressed }),
  };
  return {
    ...transfer,
    containerRecommendation: recommendContainer({ inputBytes: size, needsExtraction: data.needsExtraction, visualArtifact: data.visualArtifact, wantsTextTransport: data.wantsTextTransport }),
    requestedRecipes: (Array.isArray(data.formats) ? data.formats : ['loaf', 'gptgif', 'pngspeak']).filter((format) => ['loaf', 'gptgif', 'pngspeak'].includes(format)),
    privacy: 'No binary media was uploaded or stored.',
  };
}

export async function verifyStripeSignature(rawBody, signatureHeader, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || !signatureHeader) return false;
  const parts = signatureHeader.split(',').map((part) => part.split('=', 2));
  const timestamp = parts.find(([key]) => key === 't')?.[1];
  const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value);
  if (!/^\d+$/.test(timestamp || '') || signatures.length === 0) return false;
  const parsedTimestamp = Number(timestamp);
  if (!Number.isSafeInteger(parsedTimestamp) || Math.abs(nowSeconds - parsedTimestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${rawBody}`)));
  return signatures.some((signature) => safeHexEqual(signature, expected));
}

export async function createStripeCheckout(env, request, report, { priceCents = PRICE_CENTS, productName = 'LoaF Media Transfer Report', idempotencyPrefix = 'loaf-media' } = {}) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET || !env.PAYMENT_RECEIPTS) return json({ error: 'Stripe checkout is not configured.' }, 503);
  if (!Number.isSafeInteger(priceCents) || priceCents < 1 || priceCents > 100_000 || typeof productName !== 'string' || !productName.trim() || productName.length > 120 || typeof idempotencyPrefix !== 'string' || !/^[a-z0-9-]{1,40}$/.test(idempotencyPrefix)) return json({ error: 'Stripe checkout product settings are invalid.' }, 400);
  const orderId = crypto.randomUUID().replaceAll('-', '');
  const createdAt = new Date().toISOString();
  const orderKey = `stripe:order:${orderId}`;
  await env.PAYMENT_RECEIPTS.put(orderKey, JSON.stringify({ status: 'pending', report, expectedAmountCents: priceCents, createdAt }), { expirationTtl: RECEIPT_TTL_SECONDS });

  const origin = new URL(request.url).origin;
  const body = new URLSearchParams({
    mode: 'payment',
    success_url: `${origin}/v1/stripe-report?order_id=${orderId}`,
    cancel_url: `${origin}/payments?checkout=cancelled`,
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(priceCents),
    'line_items[0][price_data][product_data][name]': productName.trim(),
    'line_items[0][quantity]': '1',
    client_reference_id: orderId,
    'metadata[product]': PRODUCT,
    'metadata[order_id]': orderId,
  });
  let response;
  try {
    response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `${idempotencyPrefix}-${orderId}`,
      },
      body,
    });
  } catch {
    await env.PAYMENT_RECEIPTS.delete(orderKey);
    return json({ error: 'Stripe checkout could not be reached.' }, 502);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.url !== 'string') {
    await env.PAYMENT_RECEIPTS.delete(orderKey);
    return json({ error: 'Stripe could not create a Checkout Session.' }, 502);
  }
  return json({ id: data.id, url: data.url, orderId, reportUrl: `${origin}/v1/stripe-report?order_id=${orderId}` });
}

export async function handleStripeWebhook(env, request, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!env.STRIPE_WEBHOOK_SECRET || !env.PAYMENT_RECEIPTS) return json({ error: 'Stripe webhook is not configured.' }, 503);
  const rawBody = await request.text();
  if (rawBody.length > 1_000_000) return json({ error: 'Webhook body is too large.' }, 413);
  if (!(await verifyStripeSignature(rawBody, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET, nowSeconds))) {
    return json({ error: 'Invalid Stripe signature.' }, 400);
  }
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid Stripe event.' }, 400);
  }
  const session = event.data?.object;
  if (!event.id || !session || typeof session !== 'object') return json({ error: 'Invalid Stripe event.' }, 400);
  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'].includes(event.type)) {
    return json({ received: true, ignored: true });
  }
  if (session.metadata?.product !== PRODUCT) return json({ received: true, ignored: true });
  const orderId = session.metadata?.order_id;
  if (!/^[a-f0-9]{32}$/.test(orderId || '') || session.mode !== 'payment') return json({ error: 'Invalid order metadata.' }, 400);
  const orderKey = `stripe:order:${orderId}`;
  const eventKey = `stripe:event:${event.id}`;
  if (await env.PAYMENT_RECEIPTS.get(eventKey)) return json({ received: true, duplicate: true });
  const existingText = await env.PAYMENT_RECEIPTS.get(orderKey);
  if (!existingText) return json({ error: 'Checkout order was not found.' }, 500);
  let order;
  try {
    order = JSON.parse(existingText);
  } catch {
    return json({ error: 'Checkout order record is invalid.' }, 500);
  }

  if (event.type === 'checkout.session.async_payment_failed') {
    order.status = 'failed';
    order.updatedAt = new Date(nowSeconds * 1000).toISOString();
  } else {
    if (session.payment_status !== 'paid' || session.currency !== 'usd' || session.amount_total !== (order.expectedAmountCents ?? PRICE_CENTS)) {
      if (event.type === 'checkout.session.completed') {
        await env.PAYMENT_RECEIPTS.put(eventKey, 'ignored', { expirationTtl: RECEIPT_TTL_SECONDS });
        return json({ received: true, ignored: true });
      }
      return json({ error: 'Stripe session is not a paid report checkout.' }, 400);
    }
    order.status = 'paid';
    order.paidAt = new Date(nowSeconds * 1000).toISOString();
  }
  await env.PAYMENT_RECEIPTS.put(orderKey, JSON.stringify(order), { expirationTtl: RECEIPT_TTL_SECONDS });
  await env.PAYMENT_RECEIPTS.put(eventKey, 'processed', { expirationTtl: RECEIPT_TTL_SECONDS });
  return json({ received: true });
}

export async function getStripeReport(env, orderId) {
  if (!/^[a-f0-9]{32}$/.test(orderId || '') || !env.PAYMENT_RECEIPTS) return json({ error: 'Report not found.' }, 404);
  const stored = await env.PAYMENT_RECEIPTS.get(`stripe:order:${orderId}`);
  if (!stored) return json({ error: 'Report not found.' }, 404);
  let order;
  try {
    order = JSON.parse(stored);
  } catch {
    return json({ error: 'Report not found.' }, 404);
  }
  if (order.status === 'failed') return json({ error: 'Payment did not complete.' }, 402);
  if (order.status !== 'paid') return json({ status: 'payment_pending', message: 'Stripe is confirming payment. Retry this URL shortly.' }, 202);
  return json({ status: 'paid', paidAt: order.paidAt, report: order.report });
}
