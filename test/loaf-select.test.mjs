import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToBase64, decodeLoafText, encodeLoafBundle } from '../binary-formats.mjs';
import { selectLoafFiles } from '../loaf-select.mjs';

const bytes=value=>bytesToBase64(new TextEncoder().encode(value));

test('select exact files and directory contents into a verified LoaF subset',async()=>{
  const source=await encodeLoafBundle([{path:'captions/en.vtt',dataBase64:bytes('WEBVTT\n')},{path:'captions/fr.vtt',dataBase64:bytes('WEBVTT\n')},{path:'media/poster.png',dataBase64:bytes('poster')},{path:'readme.txt',dataBase64:bytes('notes')}]);
  const result=await selectLoafFiles(source.text,{paths:['readme.txt'],directories:['captions']});
  const selected=await decodeLoafText(result.content);
  assert.equal(result.checksumValid,true);
  assert.deepEqual(result.selectedFiles.map(file=>file.path),['captions/en.vtt','captions/fr.vtt','readme.txt']);
  assert.deepEqual(selected.files.map(file=>file.path),result.selectedFiles.map(file=>file.path));
  assert.equal(selected.checksumValid,true);
  assert.equal(result.sourceFiles,4);
  assert.equal(result.selectedCount,3);
});

test('select rejects empty, unsafe, duplicate and unmatched selectors',async()=>{
  const source=await encodeLoafBundle([{path:'a/file.bin',dataBase64:bytes('one')}]);
  await assert.rejects(()=>selectLoafFiles(source.text),/Provide 1 to 100/);
  await assert.rejects(()=>selectLoafFiles(source.text,{paths:['../secret']}),/safe relative/);
  await assert.rejects(()=>selectLoafFiles(source.text,{paths:['a/file.bin','a/file.bin']}),/unique/);
  await assert.rejects(()=>selectLoafFiles(source.text,{paths:['missing.bin']}),/does not contain/);
  await assert.rejects(()=>selectLoafFiles(source.text,{directories:['missing']}),/no files under/);
  await assert.rejects(()=>selectLoafFiles(source.text.replace(/SHA256\(-\)=./,'SHA256(-)=0'),{paths:['a/file.bin']}),/checksum mismatch/);
});
