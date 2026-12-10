import assert from 'node:assert/strict';
import test from 'node:test';
import app from '../worker.mjs';
import { projectAuditPage } from '../project-audit.mjs';

test('project dependency page is browser-only and covers XML references and ambiguity reporting',()=>{
 const html=projectAuditPage();
 for(const marker of ['.fcpxml','.xml','webkitdirectory','id=\"files\"','DOMParser','parsererror','unique-basename-only','ambiguous-basename','no-candidate','project-dependency-audit.json','project-dependency-audit.csv','does not modify the project','50000'])assert.ok(html.includes(marker),marker);
 assert.ok(!html.includes('fetch('));
});
test('project audit route returns static page with a restrictive CSP',async()=>{
 const response=await app.request('/project-audit');assert.equal(response.status,200);assert.match(response.headers.get('content-security-policy'),/default-src 'none'/);assert.match(await response.text(),/Project dependency preflight/);
});

test('project reference preflight distinguishes exact, unique, ambiguous, and missing media',async()=>{
 const {reconcileProjectReferences}=await import('../project-audit.mjs');
 const result=reconcileProjectReferences([
  {reference:'Footage/ok.mov'},
  {reference:'/oldroot/Audio/voice.wav'},
  {reference:'/oldroot/Duplicate.mov'},
  {reference:'/oldroot/not-here.mov'}
 ],[
  {path:'Footage/ok.mov',base:'ok.mov',bytes:12},
  {path:'NewFolder/voice.wav',base:'voice.wav',bytes:20},
  {path:'A/Duplicate.mov',base:'Duplicate.mov',bytes:5},
  {path:'B/Duplicate.mov',base:'Duplicate.mov',bytes:6}
 ]);
 assert.equal(result.matched[0].match,'Footage/ok.mov');
 assert.equal(result.possible[0].candidate,'NewFolder/voice.wav');
 assert.deepEqual(result.ambiguous[0].candidates,['A/Duplicate.mov','B/Duplicate.mov']);
 assert.equal(result.missing[0].reference,'/oldroot/not-here.mov');
 const basenameOnly=reconcileProjectReferences([{reference:'/oldroot/Footage/ok.mov'},{reference:'/oldroot/Duplicate.mov'}],[{path:'ok.mov',base:'ok.mov',bytes:12},{path:'Duplicate.mov',base:'Duplicate.mov',bytes:5},{path:'Duplicate.mov',base:'Duplicate.mov',bytes:6}]);
 assert.equal(basenameOnly.matched.length,0);assert.equal(basenameOnly.possible.length,1);assert.equal(basenameOnly.ambiguous.length,1);
});

test('rendered project audit JavaScript parses after HTML template escaping',()=>{
 const html=projectAuditPage(),script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);assert.doesNotThrow(()=>new Function(script));
});
