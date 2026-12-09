const MAX_URL=2048;
export const PUBLIC_PAGE_LIMITS={maxHtmlBytes:180000,maxRobotsBytes:131072,maxRedirects:3,maxAssets:100,userAgent:'LoaFMediaLabBot/1.0 (+https://github.com/gptenv/loaf-gptgif-pngspeak-media-lab)'};
export function validatePublicPageUrl(value){
  if(typeof value!=='string'||value.length>MAX_URL)throw new Error('url must be a public HTTP(S) URL under 2048 characters.');
  let url;try{url=new URL(value);}catch{throw new Error('url must be a valid public HTTP(S) URL.');}
  const host=url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port&&url.port!==(url.protocol==='https:'?'443':'80')||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||host.endsWith('.test')||host.endsWith('.invalid')||host.endsWith('.example')||/^\d+(\.\d+){0,3}$/.test(host)||host.includes(':'))throw new Error('Only public HTTP(S) hosts on standard ports are supported.');
  url.hash='';return url;
}
export function robotsAllows(robotsText,url,userAgent='*'){
  const groups=[];let group=null;
  for(const raw of String(robotsText||'').split(/\r?\n/)){
    const line=raw.replace(/#.*/,'').trim();const i=line.indexOf(':');if(i<0)continue;
    const key=line.slice(0,i).trim().toLowerCase(),value=line.slice(i+1).trim();
    if(key==='user-agent'){
      if(!group||group.rules.length){group={agents:[],rules:[]};groups.push(group);}group.agents.push(value.toLowerCase());
    }else if(['allow','disallow'].includes(key)&&group&&value)group.rules.push({allow:key==='allow',value});
  }
  const token=userAgent.toLowerCase();const applicable=groups.filter(g=>g.agents.some(a=>a==='*'||token.includes(a)));
  if(!applicable.length)return {allowed:true,matchedRule:null};
  const mostSpecific=Math.max(...applicable.flatMap(g=>g.agents.filter(a=>a==='*'||token.includes(a)).map(a=>a==='*'?0:a.length)));
  const rules=applicable.filter(g=>g.agents.some(a=>(a==='*'?0:a.length)===mostSpecific)).flatMap(g=>g.rules);
  const target=url.pathname+url.search;let best=null;
  for(const rule of rules){const pattern=rule.value;const escaped=pattern.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replaceAll('*','.*').replace(/\\\$$/,'$');let matches=false;try{matches=new RegExp('^'+escaped).test(target);}catch{}if(matches&&(!best||pattern.length>best.value.length||pattern.length===best.value.length&&rule.allow))best=rule;}
  return {allowed:!best||best.allow,matchedRule:best?`${best.allow?'Allow':'Disallow'}: ${best.value}`:null};
}

export async function readLimited(response,limit,label='Response'){
  const reader=response.body?.getReader();if(!reader)return new Uint8Array();const parts=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw new Error(`${label} exceeds the ${limit}-byte limit.`);}parts.push(value);}}
  finally{reader.releaseLock?.();}
  const out=new Uint8Array(size);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length;}return out;
}

export async function fetchSameOrigin(url,fetcher,maxRedirects=PUBLIC_PAGE_LIMITS.maxRedirects){
  let current=new URL(url);
  for(let i=0;i<=maxRedirects;i++){
    const response=await fetcher(current,{redirect:'manual',headers:{'user-agent':PUBLIC_PAGE_LIMITS.userAgent,accept:'text/html, text/plain;q=0.9'}});
    if(response.status<300||response.status>399)return {response,url:current};
    const location=response.headers.get('location');if(!location)throw new Error('Origin returned a redirect without a Location header.');
    const next=validatePublicPageUrl(new URL(location,current).href);
    if(next.origin!==url.origin)throw new Error('Cross-origin redirects are not followed.');
    if(i===maxRedirects)throw new Error('Page exceeded the redirect limit.');current=next;
  }
  throw new Error('Page exceeded the redirect limit.');
}

export async function capturePublicPage(value,{fetcher=fetch,HTMLRewriterImpl=globalThis.HTMLRewriter,maxHtmlBytes=PUBLIC_PAGE_LIMITS.maxHtmlBytes}={}){
  if(!Number.isInteger(maxHtmlBytes)||maxHtmlBytes<1||maxHtmlBytes>PUBLIC_PAGE_LIMITS.maxHtmlBytes)throw new Error(`maxHtmlBytes must be between 1 and ${PUBLIC_PAGE_LIMITS.maxHtmlBytes}.`);
  const target=validatePublicPageUrl(value);
  const robotsUrl=new URL('/robots.txt',target);let robotsResponse;
  try{({response:robotsResponse}=await fetchSameOrigin(robotsUrl,fetcher,PUBLIC_PAGE_LIMITS.maxRedirects));}catch(error){throw new Error(`Could not check robots.txt: ${error.message}`);}
  if(!robotsResponse.ok)throw new Error(`robots.txt returned HTTP ${robotsResponse.status}; capture stopped.`);
  const robotsBytes=await readLimited(robotsResponse,PUBLIC_PAGE_LIMITS.maxRobotsBytes,'robots.txt');
  const policy=robotsAllows(new TextDecoder().decode(robotsBytes),target,'LoaFMediaLabBot');
  if(!policy.allowed)throw new Error(`robots.txt disallows this URL (${policy.matchedRule}).`);
  const {response,url}=await fetchSameOrigin(target,fetcher,PUBLIC_PAGE_LIMITS.maxRedirects);
  if(!response.ok)throw new Error(`Page returned HTTP ${response.status}.`);
  const type=response.headers.get('content-type')||'';if(!/^text\/html\b/i.test(type))throw new Error('Page is not served as HTML.');
  if(typeof HTMLRewriterImpl!=='function')throw new Error('HTMLRewriter is unavailable in this runtime.');
  const bytes=await readLimited(response,maxHtmlBytes,'HTML page');
  const html=new TextDecoder('utf-8',{fatal:false}).decode(bytes);const metadata={title:'',description:'',headings:[],links:[],images:[],media:[]};
  let heading='';
  const rewriter=new HTMLRewriterImpl()
    .on('title',new class{ text(t){if(t.last)metadata.title+=t.text;else metadata.title+=t.text;} })
    .on('meta',new class{ element(e){const name=(e.getAttribute('name')||e.getAttribute('property')||'').toLowerCase();if(['description','og:description'].includes(name)&&!metadata.description)metadata.description=e.getAttribute('content')||'';} })
    .on('h1,h2,h3',new class{ element(e){heading='';} text(t){heading+=t.text;if(t.last&&heading.trim())metadata.headings.push(heading.trim().slice(0,500));} })
    .on('a[href]',new class{ element(e){if(metadata.links.length<PUBLIC_PAGE_LIMITS.maxAssets){try{const u=new URL(e.getAttribute('href'),url);if(['http:','https:'].includes(u.protocol)&&u.href.length<=MAX_URL)metadata.links.push({url:u.href,text:(e.getAttribute('aria-label')||e.getAttribute('title')||'').slice(0,300)});}catch{}}} })
    .on('img[src],source[src],video[src],audio[src]',new class{ element(e){if(metadata.images.length+metadata.media.length>=PUBLIC_PAGE_LIMITS.maxAssets)return;try{const u=new URL(e.getAttribute('src'),url);if(!['http:','https:'].includes(u.protocol)||u.href.length>MAX_URL)return;const item={url:u.href,alt:(e.getAttribute('alt')||'').slice(0,300),type:e.tagName.toLowerCase()};if(item.type==='img')metadata.images.push(item);else metadata.media.push(item);}catch{}} });
  await rewriter.transform(new Response(html,{headers:{'content-type':'text/html;charset=utf-8'}})).text();
  for(const key of ['links','images','media'])metadata[key]=[...new Map(metadata[key].map(item=>[item.url,item])).values()];
  return {url:url.href,robots:{checked:true,allowed:true},bytes:bytes.length,...metadata,archiveFiles:[{path:'capture.json',dataBase64:btoa(unescape(encodeURIComponent(JSON.stringify({capturedAt:new Date().toISOString(),...metadata}))))},{path:'page.html',dataBase64:btoa(unescape(encodeURIComponent(html)))}]};
}

export async function crawlPublicSite(value,{maxPages=4,depth=1,fetcher=fetch,HTMLRewriterImpl=globalThis.HTMLRewriter,pageCapture=capturePublicPage}={}){
  if(!Number.isInteger(maxPages)||maxPages<1||maxPages>8)throw new Error('maxPages must be an integer between 1 and 8.');
  if(!Number.isInteger(depth)||depth<0||depth>2)throw new Error('depth must be an integer between 0 and 2.');
  const start=validatePublicPageUrl(value),origin=start.origin,queue=[{url:start,depth:0}],visited=new Set(),pages=[],errors=[];
  const maxTotalHtmlBytes=180000,maxPageBytes=Math.floor(maxTotalHtmlBytes/maxPages),htmlFiles=[];
  while(queue.length&&pages.length<maxPages){
    const item=queue.shift(),key=item.url.href;
    if(visited.has(key))continue;visited.add(key);
    let captured;
    try{captured=await pageCapture(key,{fetcher,HTMLRewriterImpl,maxHtmlBytes:maxPageBytes});}
    catch(error){errors.push({url:key,error:String(error.message||error).slice(0,300)});continue;}
    if(new URL(captured.url).origin!==origin){errors.push({url:key,error:'Capture redirected outside the starting origin.'});continue;}
    const html=captured.archiveFiles?.find(file=>file.path==='page.html');
    if(!html)throw new Error('A captured page did not include its HTML payload.');
    htmlFiles.push(html.dataBase64);
    pages.push({url:captured.url,depth:item.depth,bytes:captured.bytes,title:String(captured.title||'').slice(0,500),description:String(captured.description||'').slice(0,500),headings:(captured.headings||[]).slice(0,10).map(value=>String(value).slice(0,200)),links:(captured.links||[]).slice(0,10),images:(captured.images||[]).slice(0,5),media:(captured.media||[]).slice(0,5)});
    if(item.depth>=depth)continue;
    for(const link of captured.links||[]){
      if(queue.length+pages.length>=maxPages*4)break;
      try{const next=validatePublicPageUrl(new URL(link.url,captured.url).href);if(next.origin!==origin)continue;const nextKey=next.href;if(!visited.has(nextKey)&&!queue.some(entry=>entry.url.href===nextKey))queue.push({url:next,depth:item.depth+1});}catch{}
    }
  }
  if(!pages.length)throw new Error(`No pages could be captured: ${errors[0]?.error||'no eligible pages were found.'}`);
  const archiveFiles=htmlFiles.map((dataBase64,index)=>({path:`pages/${String(index+1).padStart(3,'0')}.html`,dataBase64}));
  const manifest={capturedAt:new Date().toISOString(),startUrl:start.href,origin,maxPages,depth,pages:pages.map(({url,depth:pageDepth,bytes,title,description,headings})=>({url,depth:pageDepth,bytes,title,description,headings})),errors};
  archiveFiles.push({path:'crawl.json',dataBase64:btoa(unescape(encodeURIComponent(JSON.stringify(manifest))))});
  return {...manifest,archiveFiles};
}
