import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditCaptionBatch,CAPTION_BATCH_LIMITS} from '../caption-audit.mjs';
import {encodeLoafBundle,decodeLoafText} from '../binary-formats.mjs';

const srt='1\n00:00:01,000 --> 00:00:02,000\nHello World!\n\n2\n00:00:01,500 --> 00:00:03,000\nThe world is here.\n';
const vtt='WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nWorld begins.\n';

test('batch caption audit reports durations, overlaps and glossary counts across SRT and VTT',()=>{
  const result=auditCaptionBatch({files:[{filename:'en.srt',content:srt},{filename:'fr.vtt',content:vtt}],terms:['world','here']});
  assert.equal(result.fileCount,2);assert.equal(result.totalCueCount,3);assert.equal(result.totalDurationMs,4000);assert.equal(result.overlapCount,1);
  assert.deepEqual(result.termCounts,[{term:'world',count:3,files:['en.srt','fr.vtt']},{term:'here',count:1,files:['en.srt']}]);
  assert.equal(result.files[0].overlapCount,1);assert.equal(result.files[0].terms[0].count,2);assert.equal(result.spellCheck,'Not performed; no dictionary or language model is used.');
});

test('batch replacement changes cue text only and reports source and output hashes',()=>{
  const result=auditCaptionBatch({files:[{filename:'en.srt',content:srt}],replacements:[{find:'world',replace:'planet'}]});
  assert.match(result.files[0].outputContent,/00:00:01,000 --> 00:00:02,000\nHello planet!/);
  assert.match(result.files[0].outputContent,/00:00:01,500 --> 00:00:03,000\nThe planet is here\./);
  assert.notEqual(result.files[0].sourceSha256,result.files[0].cleanSha256);assert.equal(result.files[0].replacementCount,2);
});

test('replacement output packages into a checksum-verifiable LoaF archive',async()=>{
  const result=auditCaptionBatch({files:[{filename:'en.srt',content:srt}],replacements:[{find:'world',replace:'planet'}]});
  const archive=await encodeLoafBundle([{path:'en.srt',dataBase64:Buffer.from(result.files[0].outputContent).toString('base64')}]);
  const decoded=await decodeLoafText(archive.text);assert.equal(decoded.checksumValid,true);assert.equal(new TextDecoder().decode(decoded.files[0].bytes),result.files[0].outputContent);
});

test('batch caption audit rejects invalid header, format, timing input, and unsafe file names',()=>{
  assert.throws(()=>auditCaptionBatch({files:[{filename:'bad.vtt',content:'not vtt'}]}),/WEBVTT header/);
  assert.throws(()=>auditCaptionBatch({files:[{filename:'bad.txt',content:srt}]}),/only \.srt and \.vtt/);
  assert.throws(()=>auditCaptionBatch({files:[{filename:'../bad.srt',content:srt}]}),/safe basename/);
  const badTiming=auditCaptionBatch({files:[{filename:'bad.srt',content:'1\n00:00:02,000 --> 00:00:01,000\nText'}]});assert.equal(badTiming.files[0].errors[0].code,'non-positive-duration');
  const malformed=auditCaptionBatch({files:[{filename:'bad.srt',content:'1\nnope --> broken\nText'}]});assert.equal(malformed.files[0].errors[0].code,'invalid-timecode');
});

test('batch caption audit enforces file and byte caps and reports reading-rate heuristics',()=>{
  assert.throws(()=>auditCaptionBatch({files:Array.from({length:CAPTION_BATCH_LIMITS.maxFiles+1},(_,i)=>({filename:`${i}.srt`,content:srt}))}),/1 to 20/);
  assert.throws(()=>auditCaptionBatch({files:[{filename:'big.srt',content:'x'.repeat(CAPTION_BATCH_LIMITS.maxFileBytes+1)}]}),/exceeds/);
  const fast=`1\n00:00:00,000 --> 00:00:00,200\n${'a'.repeat(30)}\n`;
  assert.equal(auditCaptionBatch({files:[{filename:'fast.srt',content:fast}]}).files[0].fastReadingCueCount,1);
});
