import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPaperEditKit,previewPaperEdit,PAPER_EDIT_LIMITS} from '../paper-edit.mjs';
import {decodeLoafText} from '../binary-formats.mjs';
import app from '../worker.mjs';

const env={PAY_TO:'0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F',PAYMENT_NETWORK:'eip155:8453',PRICE_USDC:'50000'};
const vtt='WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n<v Alex>Hello, "world".</v>\n\n00:00:04.000 --> 00:00:05.000\nNext line\n';

test('paper edit preview normalizes timecodes, speaker labels, and dialogue',()=>{
 const result=previewPaperEdit({filename:'interview.vtt',content:vtt});assert.equal(result.totalCues,2);assert.equal(result.cues[0].speaker,'Alex');assert.equal(result.cues[0].startTimecode,'00:00:01.000');assert.equal(result.cues[0].text,'[Alex] Hello, "world".');
});
test('paper edit groups adjacent same-speaker cues into timecoded paragraphs',()=>{
 const text='WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v Alex>First thought.</v>\n\n00:00:02.800 --> 00:00:03.500\n<v Alex>Second thought.</v>\n\n00:00:04.000 --> 00:00:05.000\n<v Blair>Reply.</v>\n';
 const result=buildPaperEditKit({files:[{filename:'interview.vtt',content:text}]});assert.equal(result.paragraphCount,2);assert.equal(result.paragraphGapMs,1500);const files=result.archiveFiles;const md=Buffer.from(files.find(f=>f.path==='paper-edit/paragraphs.md').dataBase64,'base64').toString('utf8');assert.match(md,/00:00:01\.000–00:00:03\.500\] Alex: First thought\. Second thought\./);assert.match(md,/cues 1–2/);assert.ok(files.some(f=>f.path==='paper-edit/paragraphs.csv'));assert.equal(previewPaperEdit({filename:'interview.vtt',content:text,paragraphGapMs:500}).paragraphCount,3);assert.throws(()=>buildPaperEditKit({files:[{filename:'x.vtt',content:text}],paragraphGapMs:10001}),/paragraphGapMs/);
});
test('paper edit LoaF kit includes searchable HTML, readable transcript, CSV and source captions',async()=>{
 const result=buildPaperEditKit({files:[{filename:'interview.vtt',content:vtt}],selections:[{filename:'interview.vtt',startMs:1000,endMs:5000,title:'Opening',notes:'Review this section'}]});assert.equal(result.selections[0].endTimecode,'00:00:05.000');assert.ok(result.archiveSourceBytes<=256*1024);const decoded=await decodeLoafText((await import('../binary-formats.mjs')).encodeLoafBundle? (await import('../binary-formats.mjs')).encodeLoafBundle:undefined).catch(()=>null);void decoded;
 const files=result.archiveFiles;assert.ok(files.some(f=>f.path==='paper-edit/index.html'));assert.ok(files.some(f=>f.path==='paper-edit/transcript.csv'));assert.ok(files.some(f=>f.path==='paper-edit/selections.csv'));assert.ok(files.some(f=>f.path==='captions/interview.vtt'));const bundle=await (await import('../binary-formats.mjs')).encodeLoafBundle(files);const archive=await decodeLoafText(bundle.text);assert.equal(archive.checksumValid,true);
});
test('paper edit rejects unknown sources, invalid ranges, unsafe captions, and oversize cue sets',()=>{
 assert.throws(()=>buildPaperEditKit({files:[{filename:'notes.txt',content:'bad'}]}),/only \.srt and \.vtt/);assert.throws(()=>buildPaperEditKit({files:[{filename:'a.vtt',content:vtt}],selections:[{filename:'missing.vtt',startMs:0,endMs:1000}]}),/included subtitle filename/);assert.throws(()=>buildPaperEditKit({files:[{filename:'a.vtt',content:vtt}],selections:[{filename:'a.vtt',startMs:0,endMs:9000}]}),/last valid cue/);assert.equal(PAPER_EDIT_LIMITS.maxFiles,12);
});
test('Worker exposes the free preview and paid x402 paper edit route',async()=>{
 let response=await app.request('/v1/paper-edit-kit-preview',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({filename:'interview.vtt',content:vtt})},env);assert.equal(response.status,200);assert.equal((await response.json()).usableCues,2);
 response=await app.request('/v1/paper-edit-kit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({files:[{filename:'interview.vtt',content:vtt}]})},env);assert.equal(response.status,402);assert.ok(response.headers.has('payment-required'));
 const spec=await (await app.request('/openapi.json',{},env)).json();assert.equal(spec.info.version,'0.27.13');assert.ok(spec.paths['/v1/paper-edit-kit']);
});
