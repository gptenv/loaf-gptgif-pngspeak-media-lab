import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {compareHandoffManifests,HANDOFF_SCHEMA} from '../handoff.mjs';
import {runHandoffCli} from '../handoff-cli.mjs';

test('CLI help describes local streaming operation',async()=>{const result=await runHandoffCli(['--help']);assert.equal(result.exitCode,0);assert.match(result.result,/No file contents are uploaded/);});

test('manifest comparison finds missing, extra, modified and duplicate content',()=>{
  const same='a'.repeat(64),changed='b'.repeat(64),other='c'.repeat(64);
  const expected={schema:HANDOFF_SCHEMA,files:[{path:'a.mov',size:10,sha256:same},{path:'b.wav',size:20,sha256:other},{path:'copy.mov',size:10,sha256:same}]};
  const received={schema:HANDOFF_SCHEMA,files:[{path:'a.mov',size:10,sha256:changed},{path:'new.mov',size:10,sha256:same}]};
  const result=compareHandoffManifests(expected,received);
  assert.equal(result.ok,false);assert.deepEqual(result.missing,['b.wav','copy.mov']);assert.deepEqual(result.extra,['new.mov']);assert.equal(result.modified[0].path,'a.mov');assert.equal(result.expected.duplicateContent.length,1);
});

test('manifest comparison identifies exact-content moves and leaves duplicate matches ambiguous',()=>{
  const moved='a'.repeat(64),ambiguous='b'.repeat(64),unrelated='c'.repeat(64);
  const result=compareHandoffManifests(
    {files:[{path:'old/scene.mov',size:10,sha256:moved},{path:'old/copy-a.wav',size:4,sha256:ambiguous},{path:'old/copy-b.wav',size:4,sha256:ambiguous},{path:'missing.png',size:3,sha256:unrelated}]},
    {files:[{path:'new/scene.mov',size:10,sha256:moved},{path:'new/copy.wav',size:4,sha256:ambiguous}]}
  );
  assert.deepEqual(result.exactContentMoves,[{from:'old/scene.mov',to:'new/scene.mov',size:10,sha256:moved}]);
  assert.deepEqual(result.ambiguousContentMoves,[{sha256:ambiguous,expectedPaths:['old/copy-a.wav','old/copy-b.wav'],receivedPaths:['new/copy.wav']}]);
  assert.deepEqual(result.missing,['missing.png','old/copy-a.wav','old/copy-b.wav','old/scene.mov']);
  assert.deepEqual(result.extra,['new/copy.wav','new/scene.mov']);
  assert.equal(result.ok,false);
});

test('manifest comparison rejects inconsistent sizes for an otherwise matching content hash',()=>{
  const sha256='d'.repeat(64);
  const result=compareHandoffManifests(
    {files:[{path:'old/scene.mov',size:10,sha256}]},
    {files:[{path:'new/scene.mov',size:11,sha256}]}
  );
  assert.deepEqual(result.exactContentMoves,[]);
  assert.deepEqual(result.inconsistentContentMatches,[{from:'old/scene.mov',to:'new/scene.mov',expectedSize:10,receivedSize:11,sha256}]);
});

test('manifest comparison rejects unsafe relative paths and bad checksums',()=>{
  assert.throws(()=>compareHandoffManifests({files:[{path:'../secret',size:0,sha256:'a'.repeat(64)}]},{files:[]}),/Unsafe relative/);
  assert.throws(()=>compareHandoffManifests({files:[{path:'x',size:0,sha256:'bad'}]},{files:[]}),/invalid SHA-256/);
});

test('local CLI streams a project tree, writes a manifest, and flags delivery changes',async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'media-handoff-'));const root=path.join(temp,'project');const manifest=path.join(temp,'manifest.json');
  try{
    await mkdir(path.join(root,'media'),{recursive:true});const content=Buffer.alloc(6*1024*1024);for(let i=0;i<content.length;i++)content[i]=(i*17+3)&255;
    await writeFile(path.join(root,'media','camera.mov'),content);await writeFile(path.join(root,'media','audio.wav'),content.subarray(0,1024));
    const created=await runHandoffCli(['create','--root',root,'--manifest',manifest]);assert.equal(created.exitCode,0);assert.equal(created.result.files,2);
    const json=JSON.parse(await readFile(manifest,'utf8'));assert.equal(json.schema,HANDOFF_SCHEMA);assert.equal(json.files[0].sha256.length,64);
    const good=await runHandoffCli(['verify','--root',root,'--manifest',manifest]);assert.equal(good.exitCode,0);assert.equal(good.result.ok,true);
    await writeFile(path.join(root,'media','audio.wav'),Buffer.from('replacement'));await writeFile(path.join(root,'extra.txt'),'extra');
    const bad=await runHandoffCli(['verify','--root',root,'--manifest',manifest]);assert.equal(bad.exitCode,2);assert.deepEqual(bad.result.extra,['extra.txt']);assert.equal(bad.result.modified[0].path,'media/audio.wav');
  }finally{await rm(temp,{recursive:true,force:true});}
});
