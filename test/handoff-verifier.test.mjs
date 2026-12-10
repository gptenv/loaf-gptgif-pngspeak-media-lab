import assert from 'node:assert/strict';
import test from 'node:test';
import { handoffVerifierPage } from '../handoff-verifier.mjs';

test('browser verifier is standalone, local-only, bounded, and exports reports',()=>{
  const html=handoffVerifierPage();
  for(const marker of ['id="manifest"','webkitdirectory','crypto.subtle.digest','arrayBuffer()','64*1024*1024','512*1024*1024','10000','media-handoff-report.json','media-handoff-report.csv','authenticity','does not authenticate','referrer" content="no-referrer'])assert.ok(html.includes(marker),marker);
  assert.ok(!html.includes('fetch('));
});
