import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker.mjs';

const env={PAY_TO:'0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F',PAYMENT_NETWORK:'eip155:8453',PRICE_USDC:'50000'};
const post=(path,body)=>app.request(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},env);

test('privacy preview REST endpoint returns structured validation errors and published caps',async()=>{
  const invalid=await post('/v1/media-privacy-preview',{files:[{dataBase64:'AQID'}]});assert.equal(invalid.status,400);assert.match((await invalid.json()).error,/Unsupported image/);
  const limits=await app.request('/v1/media-privacy-limits',{},env);assert.equal(limits.status,200);assert.deepEqual(await limits.json(),{maxFiles:20,maxFileBytes:2*1024*1024,maxTotalBytes:4*1024*1024});
});

test('privacy pack REST endpoint challenges unsigned requests before processing uploads',async()=>{
  const response=await post('/v1/media-privacy-pack',{files:[{dataBase64:'AQID'}]});assert.equal(response.status,402);assert.ok(response.headers.has('payment-required'));const body=await response.json();assert.equal(body.error,'Payment required');
});

test('OpenAPI publishes privacy preview and paid pack routes',async()=>{
  const response=await app.request('/openapi.json',{},env),spec=await response.json();assert.equal(spec.info.version,'0.27.12');assert.ok(spec.paths['/v1/media-privacy-preview']);assert.ok(spec.paths['/v1/media-privacy-pack']);
});

test('payments page offers bounded image, caption and visual sequence previews plus paid pack details',async()=>{
  const response=await app.request('/payments',{},env),html=await response.text();assert.equal(response.status,200);assert.ok(html.includes('privacy-form'));assert.ok(html.includes('/v1/media-privacy-preview'));assert.ok(html.includes('caption-form'));assert.ok(html.includes('/v1/caption-batch-preview'));assert.ok(html.includes('review-form'));assert.ok(html.includes('/v1/media-review-pack-preview'));assert.ok(html.includes('POST /v1/media-review-pack'));assert.ok(html.includes('US$0.10 in USDC on Base'));assert.ok(html.includes('Selected files are sent to the Worker only after you click Preview.'));
});
