import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker.mjs';

const env={PAY_TO:'0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F',PAYMENT_NETWORK:'eip155:8453',PRICE_USDC:'50000'};
const post=(path,body)=>app.request(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},env);
const sample='1\n00:00:00,000 --> 00:00:01,000\nHello world.\n';

test('caption preview returns one-file QA and paid batch challenges unsigned requests',async()=>{
  const preview=await post('/v1/caption-batch-preview',{files:[{filename:'en.srt',content:sample}],terms:['world']});assert.equal(preview.status,200);const report=await preview.json();assert.equal(report.totalCueCount,1);assert.equal(report.termCounts[0].count,1);
  const paid=await post('/v1/caption-batch',{files:[{filename:'en.srt',content:sample}]});assert.equal(paid.status,402);assert.ok(paid.headers.has('payment-required'));
});

test('caption preview validates file count, file size and publishes limits and OpenAPI paths',async()=>{
  const multiple=await post('/v1/caption-batch-preview',{files:[{filename:'a.srt',content:sample},{filename:'b.srt',content:sample}]});assert.equal(multiple.status,400);
  const large=await post('/v1/caption-batch-preview',{files:[{filename:'a.srt',content:'x'.repeat(65537)}]});assert.equal(large.status,400);
  const limits=await app.request('/v1/caption-batch-limits',{},env);assert.deepEqual(await limits.json(),{maxFiles:20,maxFileBytes:131072,maxTotalBytes:262144,freeFileBytes:65536});
  const spec=await (await app.request('/openapi.json',{},env)).json();assert.equal(spec.info.version,'0.27.11');assert.ok(spec.paths['/v1/caption-batch']);assert.ok(spec.paths['/v1/caption-batch-preview']);
});
