import { crawlPublicSite, capturePublicPage } from './public-page.mjs';

const required=['og:title','og:description','og:image','og:url'];

export function auditShareCard(page){
  const tags=page.socialTags||{};
  const missing=required.filter(name=>!tags[name]);
  const warnings=[];
  if(!tags['twitter:image']&&!tags['og:image'])warnings.push('No declared X/Twitter or Open Graph image.');
  if(tags['og:url']&&page.canonicalUrl){try{if(new URL(tags['og:url'],page.url).href!==page.canonicalUrl)warnings.push('og:url and canonical URL differ.');}catch{warnings.push('og:url is not a valid URL.');}}
  if(!tags['twitter:card'])warnings.push('No explicit twitter:card; platform fallback behavior may vary.');
  return {url:page.url,title:page.title||'',canonicalUrl:page.canonicalUrl||null,tags,missingRequired:missing,warnings,readyForReview:missing.length===0,scope:'Static HTML declarations only. Does not fetch card images, execute scripts, or predict platform rendering.'};
}

export async function previewShareCard(url,options={}){
  const page=await capturePublicPage(url,options);
  return {capturedAt:new Date().toISOString(),page:auditShareCard(page),robots:page.robots};
}

export async function buildShareCardAudit(input,options={}){
  const {url,maxPages=4,depth=1}=input||{};
  const crawl=await crawlPublicSite(url,{maxPages,depth,...options});
  const pages=crawl.pages.map(page=>({ ...auditShareCard(page),depth:page.depth,bytes:page.bytes }));
  const report={schema:'share-card-audit-v1',capturedAt:crawl.capturedAt,startUrl:crawl.startUrl,origin:crawl.origin,pageCount:pages.length,summary:{ready:pages.filter(page=>page.readyForReview).length,needsReview:pages.filter(page=>!page.readyForReview).length,missingTagCounts:Object.fromEntries([...new Set(pages.flatMap(page=>page.missingRequired))].map(tag=>[tag,pages.filter(page=>page.missingRequired.includes(tag)).length]))},pages,errors:crawl.errors,scope:'Static HTML declarations only. Does not fetch card images, execute scripts, predict platform rendering, or provide SEO/legal advice.'};
  const encode=value=>btoa(unescape(encodeURIComponent(JSON.stringify(value,null,2))));
  return {...report,archiveFiles:[...crawl.archiveFiles,{path:'share-card-audit.json',dataBase64:encode(report)}]};
}
