import {test} from 'node:test';
import assert from 'node:assert/strict';
import {capturePublicPage,captureSelectedMediaAssets,captureCrawledSiteMedia,crawlPublicSite,fetchSameOrigin,readLimited,robotsAllows,validatePublicPageUrl,auditMediaMarkup,extractResponsiveImageCandidates} from '../public-page.mjs';

test('media caption coverage reports only declared markup indicators',()=>{
  const report=auditMediaMarkup('<video controls poster="cover.jpg" aria-label="Demo"><source src="movie.mp4" type="video/mp4"><track kind="captions" src="en.vtt" srclang="en" label="English"></video><audio><source src="/a.mp3"></audio><video src="javascript:alert(1)"></video>','https://example.com/watch');
  assert.equal(report.playerCount,3);assert.equal(report.videoCount,2);assert.equal(report.players[0].sources[0].url,'https://example.com/movie.mp4');assert.equal(report.players[0].captionTrackCount,1);assert.deepEqual(report.players[0].flags,[]);assert.ok(report.players[1].flags.includes('no-controls'));assert.equal(report.players[2].sourceCount,0);assert.match(report.scope,/not a WCAG/);
});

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

test('site crawl follows bounded same-origin links once and packages fetched HTML',async()=>{
  const calls=[];
  const pageCapture=async url=>{
    calls.push(url);
    if(url.endsWith('/skip'))throw new Error('robots.txt disallows this URL.');
    const links=url.endsWith('/')?['/a','/b','https://other.example/','/skip','/a#top'].map(path=>({url:new URL(path,url).href})):[];
    return {url,bytes:11,title:url,description:'',headings:[],links,images:[],media:[],archiveFiles:[{path:'page.html',dataBase64:btoa(`<h1>${url}</h1>`)}]};
  };
  const result=await crawlPublicSite('https://example.com/',{maxPages:3,depth:2,pageCapture});
  assert.deepEqual(calls,['https://example.com/','https://example.com/a','https://example.com/b']);
  assert.equal(result.pages.length,3);assert.equal(result.errors.length,0);
  assert.deepEqual(result.archiveFiles.map(file=>file.path),['pages/001.html','pages/002.html','pages/003.html','crawl.json']);
  const manifest=JSON.parse(decodeURIComponent(escape(atob(result.archiveFiles.at(-1).dataBase64))));
  assert.equal(manifest.pages.length,3);assert.equal(manifest.origin,'https://example.com');
});

test('site crawl records blocked child pages without stopping allowed captures',async()=>{
  const result=await crawlPublicSite('https://example.com/',{maxPages:2,depth:1,pageCapture:async url=>{
    if(url.endsWith('/private'))throw new Error('robots.txt disallows this URL.');
    return {url,bytes:4,title:'home',description:'',headings:[],links:[{url:'https://example.com/private'}],images:[],media:[],archiveFiles:[{path:'page.html',dataBase64:btoa('home')}]};
  }});
  assert.equal(result.pages.length,1);assert.match(result.errors[0].error,/robots\.txt disallows/);
});

test('site crawl validates public URL, page count, and depth caps',async()=>{
  await assert.rejects(crawlPublicSite('https://example.com/',{maxPages:9}),/maxPages/);
  await assert.rejects(crawlPublicSite('https://example.com/',{depth:3}),/depth/);
  await assert.rejects(crawlPublicSite('http://127.0.0.1/'),/Only public/);
});

test('selected media capture archives only discovered media and checksums the received bytes',async()=>{
  const calls=[],bytes=Uint8Array.from([0,1,2,127,128,255]);
  const result=await captureSelectedMediaAssets('https://example.com/article',['https://example.com/media/cover.png'],{
    pageCapture:async url=>({url,title:'Example story',images:[{url:'https://example.com/media/cover.png',type:'img',alt:'Cover'}],media:[],archiveFiles:[]}),
    fetcher:async url=>{calls.push(url.href);return url.pathname==='/robots.txt'?new Response('User-agent: *\nAllow: /'):
      new Response(bytes,{status:200,headers:{'content-type':'image/png'}});}
  });
  assert.deepEqual(calls,['https://example.com/robots.txt','https://example.com/media/cover.png']);
  assert.equal(result.assetCount,1);assert.equal(result.totalBytes,bytes.length);assert.match(result.assets[0].sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(result.archiveFiles.map(file=>file.path),['media-capture.json','assets/001-cover.png']);
  assert.deepEqual([...Uint8Array.from(atob(result.archiveFiles[1].dataBase64),character=>character.charCodeAt(0))],[...bytes]);
  const manifest=JSON.parse(decodeURIComponent(escape(atob(result.archiveFiles[0].dataBase64))));assert.equal(manifest.assets[0].sha256,result.assets[0].sha256);
});

test('selected media capture requires a discovered URL and respects the media host robots rules',async()=>{
  let fetches=0;const pageCapture=async url=>({url,title:'Example',images:[{url:'https://cdn.example.net/media/secret.jpg',type:'img'}],media:[],archiveFiles:[]});
  await assert.rejects(captureSelectedMediaAssets('https://example.com/',['https://cdn.example.net/other.jpg'],{pageCapture,fetcher:async()=>{fetches++;return new Response('');}}),/match an image/);
  assert.equal(fetches,0);
  await assert.rejects(captureSelectedMediaAssets('https://example.com/',['https://cdn.example.net/media/secret.jpg'],{pageCapture,fetcher:async url=>{fetches++;return url.hostname==='cdn.example.net'?new Response('User-agent: *\nDisallow: /media/'):new Response('bad');}}),/robots.txt disallows/);
  assert.equal(fetches,1);
});

test('selected media capture caps resource size and refuses non-media content',async()=>{
  const pageCapture=async url=>({url,title:'Example',images:[{url:'https://example.com/a.png',type:'img'}],media:[],archiveFiles:[]});
  await assert.rejects(captureSelectedMediaAssets('https://example.com/',['https://example.com/a.png'],{pageCapture,maxAssetBytes:4,fetcher:async url=>url.pathname==='/robots.txt'?new Response('User-agent: *\nAllow: /'):new Response(new Uint8Array(5),{headers:{'content-type':'image/png'}})}),/exceeds the 4-byte limit/);
  await assert.rejects(captureSelectedMediaAssets('https://example.com/',['https://example.com/a.png'],{pageCapture,fetcher:async url=>url.pathname==='/robots.txt'?new Response('User-agent: *\nAllow: /'):new Response('not an image',{headers:{'content-type':'text/html'}})}),/Unsupported media content type/);
});

test('site media capture bundles selected media from crawled pages with per-asset hashes',async()=>{
  const pageCapture=async url=>({url,title:url.endsWith('/article')?'Story':'Home',bytes:8,description:'',headings:[],links:url.endsWith('/')?[{url:'https://example.com/article'}]:[],images:url.endsWith('/article')?[{url:'https://example.com/assets/cover.png',type:'img'}]:[],media:[],archiveFiles:[{path:'page.html',dataBase64:btoa('<p>page</p>')}]});
  const result=await captureCrawledSiteMedia('https://example.com/',{mediaUrls:['https://example.com/assets/cover.png'],maxPages:2,depth:1,pageCapture,fetcher:async url=>url.pathname==='/robots.txt'?new Response('User-agent: *\\nAllow: /'):new Response(Uint8Array.from([1,2,3]),{headers:{'content-type':'image/png'}})});
  assert.equal(result.assetCount,1);assert.equal(result.totalBytes,3);assert.equal(result.pages.length,2);assert.ok(result.assets[0].sha256);assert.ok(result.archiveFiles.some(file=>file.path==='site-media-capture.json'));assert.ok(result.archiveFiles.some(file=>file.path==='assets/001-cover.png'));
});

test('public capture discovers and archives an explicit WebVTT subtitle track',async()=>{
  const vtt='WEBVTT\\n\\n00:00:01.000 --> 00:00:02.000\\nA caption';
  class TrackRewriter{
    constructor(){this.handlers=[]}
    on(selector,handler){this.handlers.push([selector,handler]);return this}
    transform(){const callback=this.handlers.find(([selector])=>selector==='img[src],source[src],video[src],audio[src],track[src]')?.[1];callback?.element({tagName:'track',getAttribute(name){return ({src:'/captions/en.vtt',kind:'captions',srclang:'en',label:'English'})[name]||null;}});return {text:async()=>'<video><track src="/captions/en.vtt" kind="captions" srclang="en" label="English"></video>'}}
  }
  const fetcher=async url=>url.pathname==='/robots.txt'?new Response('User-agent: *\\nAllow: /'):url.pathname==='/captions/en.vtt'?new Response(vtt,{headers:{'content-type':'text/vtt; charset=utf-8'}}):new Response('<video><track src="/captions/en.vtt" kind="captions" srclang="en" label="English"></video>',{headers:{'content-type':'text/html'}});
  const captured=await captureSelectedMediaAssets('https://example.com/watch',['https://example.com/captions/en.vtt'],{fetcher,HTMLRewriterImpl:TrackRewriter});
  assert.equal(captured.assetCount,1);assert.equal(captured.assets[0].contentType,'text/vtt');assert.equal(captured.assets[0].path,'assets/001-en.vtt');
  assert.deepEqual(captured.archiveFiles.map(file=>file.path),['media-capture.json','assets/001-en.vtt']);
  assert.equal(new TextDecoder().decode(Uint8Array.from(atob(captured.archiveFiles[1].dataBase64),character=>character.charCodeAt(0))),vtt);
});


test('responsive and lazy image candidates are inventoried without evaluating data URLs or scripts',()=>{
  const markup = `<picture><source type="image/webp" srcset="/hero-640.webp 640w, /hero-1280.webp 1280w"><img src="/hero-fallback.jpg" srcset="/hero-640.jpg 640w, /hero-1280.jpg 1280w" alt="Hero"></picture><img data-src="/lazy.jpg" data-srcset="/lazy-1.jpg 1x, /lazy-2.jpg 2x"><img srcset="data:image/png;base64,AAAA 1x, /real.png 2x"><!-- <img src="/commented.png"> --><script>const sample='<img src="/script-only.png">';</script>`;
  const images=extractResponsiveImageCandidates(markup,'https://example.com/story');
  assert.deepEqual(images.map(item=>item.url),['https://example.com/hero-fallback.jpg','https://example.com/hero-640.jpg','https://example.com/hero-1280.jpg','https://example.com/lazy.jpg','https://example.com/lazy-1.jpg','https://example.com/lazy-2.jpg','https://example.com/hero-640.webp','https://example.com/hero-1280.webp']);
  assert.equal(images[1].descriptor,'640w');assert.equal(images[0].alt,'Hero');assert.equal(images[5].discoveredFrom,'data-srcset');assert.equal(images[6].element,'picture-source');
});
