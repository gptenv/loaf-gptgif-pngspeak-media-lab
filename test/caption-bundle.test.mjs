import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeLoafBundle} from '../binary-formats.mjs';
import {indexLoafCaptions} from '../caption-bundle.mjs';

const base64=value=>Buffer.from(value,'utf8').toString('base64');

test('LoaF caption index validates the archive and returns WebVTT cues with file hashes',async()=>{
  const vtt='WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nA useful opening line.\n\n00:00:02.000 --> 00:00:03.500\nAnother line.';
  const archive=await encodeLoafBundle([{path:'assets/video.mp4',dataBase64:base64('video bytes')},{path:'captions/en.vtt',dataBase64:base64(vtt)}]);
  const result=await indexLoafCaptions(archive.text);
  assert.equal(result.checksumValid,true);assert.equal(result.captions.length,1);assert.equal(result.captions[0].path,'captions/en.vtt');
  assert.equal(result.captions[0].cueCount,2);assert.equal(result.captions[0].cues[0].start,'00:00:01.000');
  assert.equal(result.captions[0].transcriptText,'A useful opening line.\nAnother line.');assert.match(result.captions[0].sha256,/^[a-f0-9]{64}$/);
});

test('LoaF caption index rejects damaged archives and invalid VTT headers',async()=>{
  const vttArchive=await encodeLoafBundle([{path:'captions/en.vtt',dataBase64:base64('not a VTT file')}]);
  await assert.rejects(indexLoafCaptions(vttArchive.text),/no WebVTT header/);
  const valid=await encodeLoafBundle([{path:'captions/en.vtt',dataBase64:base64('WEBVTT\n')}]);
  const [header,payload]=valid.text.split(' ');const digest=header.slice('SHA256(-)='.length);const altered='1'+digest.slice(1);
  await assert.rejects(indexLoafCaptions(`SHA256(-)=${altered} ${payload}`),/checksum mismatch/);
});
