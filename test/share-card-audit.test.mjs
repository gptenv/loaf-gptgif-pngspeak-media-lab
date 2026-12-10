import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditShareCard,buildShareCardAudit} from '../share-card-audit.mjs';
import app from '../worker.mjs';

test('share card audit flags missing declarations and canonical mismatch',()=>{
  const report=auditShareCard({url:'https://example.com/story',canonicalUrl:'https://example.com/story',title:'Story',socialTags:{'og:title':'Story','og:description':'Summary','og:image':'https://cdn.example.com/card.png','og:url':'https://example.com/other'}});
  assert.deepEqual(report.missingRequired,[]);
  assert.ok(report.warnings.some(value=>value.includes('og:url and canonical URL differ')));
  assert.ok(report.warnings.some(value=>value.includes('twitter:card')));
  assert.equal(report.readyForReview,true);
});

test('malformed declared share URL is reported instead of crashing the audit',()=>{
  const report=auditShareCard({url:'https://example.com/story',canonicalUrl:'https://example.com/story',socialTags:{'og:url':'http://%'}});
  assert.ok(report.warnings.includes('og:url is not a valid URL.'));
  assert.equal(report.readyForReview,false);
});

test('paid site audit packages findings and records pages with missing tags',async()=>{
  const pageCapture=async url=>({url,bytes:100,title:'Page',description:'',canonicalUrl:null,socialTags:{},headings:[],links:[],images:[],media:[],archiveFiles:[{path:'page.html',dataBase64:btoa('<html></html>')}]});
  const result=await buildShareCardAudit({url:'https://example.com/',maxPages:1,depth:0},{pageCapture});
  assert.equal(result.schema,'share-card-audit-v1');
  assert.equal(result.pageCount,1);
  assert.equal(result.summary.needsReview,1);
  assert.deepEqual(result.pages[0].missingRequired,['og:title','og:description','og:image','og:url']);
  assert.ok(result.archiveFiles.some(file=>file.path==='share-card-audit.json'));
  assert.ok(result.archiveFiles.some(file=>file.path==='pages/001.html'));
});

test('Worker exposes free preview and paid share-card audit routes',async()=>{
  const env={PAY_TO:'0x8CDcbCAC0453b1e94aFf0DDB552d409fea6b7F9F'};
  const invalid=await app.request('/v1/web/share-card-preview',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url:'http://127.0.0.1/'})},env);
  assert.equal(invalid.status,400);
  const paid=await app.request('/v1/web/share-card-audit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url:'https://example.org/'})},env);
  assert.equal(paid.status,402);
  assert.ok(paid.headers.has('payment-required'));
  const spec=await(await app.request('/openapi.json',{},env)).json();
  assert.equal(spec.info.version,'0.27.11');
  assert.ok(spec.paths['/v1/web/share-card-preview']);
  assert.ok(spec.paths['/v1/web/share-card-audit']);
});
