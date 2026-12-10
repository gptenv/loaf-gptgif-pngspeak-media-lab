import assert from 'node:assert/strict';
import test from 'node:test';
import app from '../worker.mjs';

test('browser verifier route sends a standalone page with no-cache CSP restrictions',async()=>{
  const response=await app.request('/handoff-verifier');
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/text\/html/);
  assert.match(response.headers.get('content-security-policy'),/default-src 'none'/);
  const html=await response.text();
  assert.match(html,/Check a delivered media folder/);
  assert.match(html,/crypto\.subtle\.digest/);
  assert.doesNotMatch(html,/fetch\(/);
});
