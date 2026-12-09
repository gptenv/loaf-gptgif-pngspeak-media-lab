import {test} from 'node:test';
import assert from 'node:assert/strict';
import {capturePublicPage,fetchSameOrigin,readLimited,robotsAllows,validatePublicPageUrl} from '../public-page.mjs';

test('public page URLs reject local, credentialed, and nonstandard-port targets',()=>{
  for(const value of ['file:///etc/passwd','http://localhost/','http://127.0.0.1/','https://user:pass@example.com/','https://example.com:8443/'])assert.throws(()=>validatePublicPageUrl(value));
  assert.equal(validatePublicPageUrl('https://example.com/a#section').href,'https://example.com/a');
});

test('robots matching uses longest rule and allow wins ties',()=>{
  const url=new URL('https://example.com/media/private/file.jpg');
  assert.equal(robotsAllows('User-agent: *\nDisallow: /media/\nAllow: /media/public/',url).allowed,false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /media/\nAllow: /media/private/',url).allowed,true);
});

test('robots uses the most specific matching agent group',()=>{
  const url=new URL('https://example.com/private/page');
  const rules='User-agent: *\nDisallow: /\n\nUser-agent: LoaFMediaLab\nAllow: /private/';
  assert.equal(robotsAllows(rules,url,'LoaFMediaLab').allowed,true);
});

test('same-origin redirects are followed manually within the cap',async()=>{
  const calls=[];const result=await fetchSameOrigin(new URL('https://example.com/start'),async url=>{calls.push(url.href);return url.pathname==='/start'?new Response(null,{status:302,headers:{location:'/final'}}):new Response('ok');},2);
  assert.deepEqual(calls,['https://example.com/start','https://example.com/final']);assert.equal(await result.response.text(),'ok');
});

test('cross-origin redirects are rejected before following them',async()=>{
  let calls=0;await assert.rejects(fetchSameOrigin(new URL('https://example.com/start'),async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://other.com/final'}});},2),/Cross-origin redirects/);assert.equal(calls,1);
});

test('response bodies are canceled when their byte limit is exceeded',async()=>{
  const response=new Response(new Uint8Array(9));await assert.rejects(readLimited(response,8,'HTML page'),/exceeds the 8-byte limit/);
});

test('page capture stops when robots.txt denies the requested path',async()=>{
  let pageFetched=false;
  const fetcher=async url=>url.pathname==='/robots.txt'?new Response('User-agent: *\nDisallow: /private/',{status:200}):(pageFetched=true,new Response('<title>secret</title>',{status:200,headers:{'content-type':'text/html'}}));
  await assert.rejects(capturePublicPage('https://example.com/private/page',{fetcher}),/robots.txt disallows/);assert.equal(pageFetched,false);
});
