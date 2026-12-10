import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker.mjs';
import { buildCaptionSearchKit, previewCaptionSearch } from '../caption-search.mjs';
import { encodeLoafBundle, decodeLoafText } from '../binary-formats.mjs';

const env={PAY_TO:'0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F',PAYMENT_NETWORK:'eip155:8453',PRICE_USDC:'50000'};
const first='WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nWe begin the interview.\n\n00:00:02.100 --> 00:00:03.000\nThe silver comet arrives.\n\n00:00:03.100 --> 00:00:04.000\nWe end the interview.\n';
const second='1\n00:00:10,000 --> 00:00:11,000\nThe SILVER comet returns.\n';

test('free caption search finds literal case-insensitive phrases with neighboring cue context',()=>{
 const result=previewCaptionSearch({filename:'one.vtt',content:first,query:'silver comet'});
 assert.equal(result.matchCount,1);assert.equal(result.matches[0].startTimecode,'00:00:02.100');assert.equal(result.matches[0].previous,'We begin the interview.');assert.equal(result.matches[0].next,'We end the interview.');
});
test('paid library kit searches multiple files and packages timestamped LoaF evidence',async()=>{
 const sourceAssets=[{captionFilename:'one.vtt',sourceFilename:'interview.mov',sourceSha256:'a'.repeat(64),sourceBytes:1234,durationMs:4000,frameRate:'23.976'}];
 const result=buildCaptionSearchKit({files:[{filename:'one.vtt',content:first},{filename:'two.srt',content:second}],queries:['silver comet','interview'],sourceAssets});
 assert.equal(result.matchCount,4);assert.equal(result.fileCount,2);assert.equal(result.transcriptAssets[0].captionSha256.length,64);assert.equal(result.transcriptAssets[0].sourceAsset.frameRate,'23.976');assert.ok(result.archiveFiles.some(f=>f.path==='caption-search/matches.csv'));assert.ok(result.archiveFiles.some(f=>f.path==='caption-search/source-manifest.json'));const manifest=JSON.parse(Buffer.from(result.archiveFiles.find(f=>f.path==='caption-search/source-manifest.json').dataBase64,'base64').toString('utf8'));assert.equal(manifest.assets[0].sourceAsset.filename,'interview.mov');assert.match(manifest.scope,/not independently verified/);const bundle=await encodeLoafBundle(result.archiveFiles);assert.equal((await decodeLoafText(bundle.text)).checksumValid,true);
});
test('caption search rejects unsafe paths and oversized free previews',()=>{
 assert.throws(()=>buildCaptionSearchKit({files:[{filename:'../unsafe.vtt',content:first}],queries:['comet']}),/safe basename/);
 assert.throws(()=>buildCaptionSearchKit({files:[{filename:'one.vtt',content:first}],queries:['comet'],sourceAssets:[{captionFilename:'one.vtt',sourceFilename:'clip.mov',sourceSha256:'bad'}]}),/64-character SHA-256/);
 assert.throws(()=>previewCaptionSearch({filename:'one.vtt',content:first,query:'x'.repeat(121)}),/characters/);
});
test('Worker exposes the free preview and paid x402 caption search kit',async()=>{
 let response=await app.request('/v1/caption-search-preview',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({filename:'one.vtt',content:first,query:'silver comet'})},env);assert.equal(response.status,200);assert.equal((await response.json()).matchCount,1);
 response=await app.request('/v1/caption-search-kit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({files:[{filename:'one.vtt',content:first}],queries:['comet']})},env);assert.equal(response.status,402);assert.ok(response.headers.has('payment-required'));
 const spec=await(await app.request('/openapi.json',{},env)).json();assert.equal(spec.info.version,'0.27.13');assert.ok(spec.paths['/v1/caption-search-kit']);
});
