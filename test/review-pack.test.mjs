import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMediaReviewPack,REVIEW_PACK_LIMITS} from '../review-pack.mjs';
import {encodeLoafBundle,decodeLoafText} from '../binary-formats.mjs';
import app from '../worker.mjs';

const png=()=>{const b=new Uint8Array(24);b.set([137,80,78,71,13,10,26,10]);b.set([73,72,68,82],12);b.set([0,0,0,2],16);b.set([0,0,0,3],20);return Buffer.from(b).toString('base64');};
const frames=[{filename:'shot-001.png',timestampMs:500,dataBase64:png()},{filename:'shot-003.png',timestampMs:1500,dataBase64:png()}];
const captions={filename:'en.vtt',content:'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nFirst line\n\n00:00:01.000 --> 00:00:02.000\nSecond line\n'};
const env={PAY_TO:'0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F',PAYMENT_NETWORK:'eip155:8453',PRICE_USDC:'100000'};

test('review preview reports dimensions, duplicate bytes, gaps and caption matches',()=>{
  const report=buildMediaReviewPack({frames,captions},{preview:true});
  assert.equal(report.frameCount,2);assert.equal(report.dimensionsConsistent,true);assert.deepEqual(report.sequenceGaps,[2]);
  assert.equal(report.duplicateFiles.length,1);assert.equal(report.frames[0].activeCaptions[0],'First line');assert.equal(report.frames[1].activeCaptions[0],'Second line');
});

test('paid review bundle contains frames, captions, HTML and a verifiable LoaF',async()=>{
  const result=buildMediaReviewPack({title:'Launch review',frames,captions});
  assert.ok(result.archiveFiles.some(f=>f.path==='review/index.html'));assert.ok(result.archiveFiles.some(f=>f.path==='review/report.json'));
  const bundle=await encodeLoafBundle(result.archiveFiles);const decoded=await decodeLoafText(bundle.text);
  assert.equal(decoded.checksumValid,true);assert.deepEqual(decoded.files.map(f=>f.path).sort(),['captions/en.vtt','frames/shot-001.png','frames/shot-003.png','review/index.html','review/report.json'].sort());
  assert.match(new TextDecoder().decode(decoded.files.find(f=>f.path==='review/index.html').bytes),/First line/);
});

test('review inputs reject unsafe names, malformed images and over-limit free previews',()=>{
  assert.throws(()=>buildMediaReviewPack({frames:[{...frames[0],filename:'../bad.png'}]},{preview:true}),/safe basename/);
  assert.throws(()=>buildMediaReviewPack({frames:[{...frames[0],dataBase64:Buffer.from('nope').toString('base64')}]},{preview:true}),/readable PNG/);
  assert.throws(()=>buildMediaReviewPack({frames:Array(4).fill(frames[0])},{preview:true}),/at most 3 frames/);
  assert.equal(REVIEW_PACK_LIMITS.maxFrames,24);
});

test('Worker exposes free review preview and x402 payment challenge',async()=>{
  let response=await app.request('/v1/media-review-pack-preview',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({frames:[frames[0]],captions})},env);assert.equal(response.status,200);assert.equal((await response.json()).frameCount,1);
  response=await app.request('/v1/media-review-pack',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({frames})},env);assert.equal(response.status,402);assert.ok(response.headers.has('payment-required'));
  const limits=await app.request('/v1/media-review-pack-limits',{},env);assert.deepEqual(await limits.json(),REVIEW_PACK_LIMITS);
  const spec=await (await app.request('/openapi.json',{},env)).json();assert.equal(spec.info.version,'0.27.13');assert.ok(spec.paths['/v1/media-review-pack']);
});
