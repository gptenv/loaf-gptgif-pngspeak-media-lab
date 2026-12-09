import {createHash} from 'node:crypto';
import {auditCaptionBatch} from './caption-audit.mjs';

export const REVIEW_PACK_LIMITS={maxFrames:24,maxFrameBytes:96*1024,maxMediaBytes:160*1024,maxCaptionBytes:32*1024,previewFrames:3,previewMediaBytes:64*1024};
const enc=new TextEncoder();
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const u32=(b,p)=>((b[p]*0x1000000)+(b[p+1]<<16)+(b[p+2]<<8)+b[p+3])>>>0;
function safeName(value){
  if(typeof value!=='string'||!value.trim()||value.length>120||/[\\/\x00-\x1f]/.test(value)||value==='.'||value==='..')throw new Error('Each frame filename must be a safe basename up to 120 characters.');
  return value.trim();
}
function imageInfo(b){
  if(b.length>=24&&b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10)return {format:'png',width:u32(b,16),height:u32(b,20)};
  if(b.length>=10&&b[0]===71&&b[1]===73&&b[2]===70&&b[3]===56&&[55,57].includes(b[4]))return {format:'gif',width:b[6]|b[7]<<8,height:b[8]|b[9]<<8};
  if(b.length>=30&&String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP'){
    const chunk=String.fromCharCode(...b.subarray(12,16));
    if(chunk==='VP8X')return {format:'webp',width:1+b[24]+(b[25]<<8)+(b[26]<<16),height:1+b[27]+(b[28]<<8)+(b[29]<<16)};
    if(chunk==='VP8L'&&b[20]===0x2f)return {format:'webp',width:1+(((b[22]&0x3f)<<8)|b[21]),height:1+(((b[24]&0x0f)<<10)|(b[23]<<2)|((b[22]&0xc0)>>6))};
    if(chunk==='VP8 '&&b.length>=30)return {format:'webp',width:(b[26]|b[27]<<8)&0x3fff,height:(b[28]|b[29]<<8)&0x3fff};
  }
  if(b.length>=4&&b[0]===0xff&&b[1]===0xd8){
    let p=2;
    while(p+4<=b.length){if(b[p]!==0xff){p++;continue;}while(b[p]===0xff)p++;const marker=b[p++];if([0xd8,0xd9,0x01,...Array.from({length:8},(_,i)=>0xd0+i)].includes(marker))continue;if(p+2>b.length)break;const n=(b[p]<<8)|b[p+1];if(n<2||p+n>b.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&n>=7)return {format:'jpeg',height:(b[p+3]<<8)|b[p+4],width:(b[p+5]<<8)|b[p+6]};p+=n;}
  }
  throw new Error('Frame file must be a readable PNG, JPEG, WebP, or GIF with supported dimensions.');
}
function parseTimestamp(value){if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>24*60*60*1000)throw new Error('Each timestampMs must be from 0 through 24 hours.');return value;}
function cuesFrom(text){
  if(!text)return [];
  const format=/^WEBVTT(?:\s|$)/.test(text.replace(/^\uFEFF/,''))?'vtt':'srt';
  const audited=auditCaptionBatch({files:[{filename:format==='vtt'?'captions.vtt':'captions.srt',content:text}]});
  const lines=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n'),cues=[];
  for(let i=0;i<lines.length;i++){
    const m=lines[i].match(/^(?:(\d{2,}:)?\d{2}:\d{2}[,.]\d{3})\s+-->\s+(?:(\d{2,}:)?\d{2}:\d{2}[,.]\d{3})/);if(!m)continue;
    const toMs=s=>{const parts=s.replace(',','.').split(':');const sec=Number(parts.pop()),min=Number(parts.pop()),hour=Number(parts.pop()||0);return ((hour*60+min)*60+sec)*1000;};
    const [start,end]=lines[i].split('-->').map(x=>x.trim().split(/\s+/)[0]);let j=i+1;if(/^\d+$/.test(lines[j]||''))j++;
    while(j<lines.length&&lines[j].trim()&& !lines[j].includes('-->'))j++;
    const body=lines.slice(i+1,j).filter(x=>!/^\d+$/.test(x.trim())).join(' ').replace(/<[^>]*>/g,'').trim();
    if(body)cues.push({startMs:toMs(start),endMs:toMs(end),text:body});i=j;
  }
  return {cues,qa:{fileCount:audited.fileCount,totalCueCount:audited.totalCueCount,totalDurationMs:audited.totalDurationMs,overlapCount:audited.overlapCount,files:audited.files.map(({filename,cueCount,overlapCount,emptyCueCount,fastReadingCueCount,errors,warnings})=>({filename,cueCount,overlapCount,emptyCueCount,fastReadingCueCount,errors,warnings}))}};
}
const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function reviewHtml(title,frames,cues){
  const cards=frames.map(f=>{const active=cues.filter(c=>f.timestampMs>=c.startMs&&f.timestampMs<c.endMs).map(c=>c.text);return `<article class="card"><div class="picture"><img loading="lazy" src="../${encodeURIComponent(f.path).replaceAll('%2F','/')}" alt="Frame at ${f.timecode}"></div><div class="meta"><b>${f.timecode}</b><span>${escapeHtml(f.filename)} · ${f.width} × ${f.height} · ${f.sha256.slice(0,12)}</span></div><p>${active.length?escapeHtml(active.join(' / ')):'No caption active'}</p></article>`;}).join('\n');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — review pack</title><style>body{font:16px system-ui,sans-serif;margin:0;background:#111827;color:#f9fafb}header{padding:24px;background:#1f2937;position:sticky;top:0}h1{margin:0 0 6px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;padding:18px}.card{background:#1f2937;border-radius:10px;overflow:hidden}.picture{height:200px;background:#030712;display:grid;place-items:center}.picture img{max-width:100%;max-height:100%;object-fit:contain}.meta{padding:12px 12px 0;display:flex;flex-direction:column;gap:4px}.meta span{color:#cbd5e1;font-size:12px;overflow-wrap:anywhere}.card p{margin:8px 12px 14px;color:#e5e7eb}a{color:#93c5fd}</style><header><h1>${escapeHtml(title)}</h1><div>${frames.length} selected frames · ${cues.length} caption cues matched · deterministic checks only</div><p>Open this file after extracting the LoaF archive. This viewer is local and does not upload files.</p></header><main class="grid">${cards}</main></html>`;
}

export function buildMediaReviewPack(input,{preview=false}={}){
  if(!input||typeof input!=='object'||!Array.isArray(input.frames)||input.frames.length<1||input.frames.length>REVIEW_PACK_LIMITS.maxFrames)throw new Error(`frames must contain 1 to ${REVIEW_PACK_LIMITS.maxFrames} images.`);
  const maxFrames=preview?REVIEW_PACK_LIMITS.previewFrames:REVIEW_PACK_LIMITS.maxFrames,maxBytes=preview?REVIEW_PACK_LIMITS.previewMediaBytes:REVIEW_PACK_LIMITS.maxMediaBytes;
  if(input.frames.length>maxFrames)throw new Error(`This request accepts at most ${maxFrames} frames.`);
  const names=new Set(),seenHashes=new Map();let mediaBytes=0,pixels=0;
  const frames=input.frames.map((frame,index)=>{
    const filename=safeName(frame?.filename);const key=filename.toLowerCase();if(names.has(key))throw new Error(`Duplicate frame filename: ${filename}.`);names.add(key);
    const timestampMs=parseTimestamp(frame.timestampMs);if(typeof frame.dataBase64!=='string'||frame.dataBase64.length>REVIEW_PACK_LIMITS.maxFrameBytes*1.4)throw new Error(`${filename}: missing or oversized base64 image.`);
    const bytes=Buffer.from(frame.dataBase64,'base64');if(!bytes.length||bytes.toString('base64').replace(/=+$/,'')!==frame.dataBase64.replace(/=+$/,''))throw new Error(`${filename}: invalid base64 image data.`);
    if(bytes.length>REVIEW_PACK_LIMITS.maxFrameBytes)throw new Error(`${filename}: frame exceeds ${REVIEW_PACK_LIMITS.maxFrameBytes} bytes.`);mediaBytes+=bytes.length;if(mediaBytes>maxBytes)throw new Error(`Frame images exceed the ${maxBytes}-byte ${preview?'preview':'batch'} limit.`);
    const info=imageInfo(bytes);if(!info.width||!info.height||info.width>10000||info.height>10000)throw new Error(`${filename}: invalid or excessive image dimensions.`);pixels+=info.width*info.height;if(pixels>100_000_000)throw new Error('Combined frame dimensions exceed 100 megapixels.');
    const hash=sha256(bytes),duplicateOf=seenHashes.get(hash);seenHashes.set(hash,filename);
    return {filename,path:`frames/${filename}`,timestampMs,timecode:new Date(timestampMs).toISOString().slice(11,23),format:info.format,width:info.width,height:info.height,bytes:bytes.length,sha256:hash,duplicateOf,dataBase64:bytes.toString('base64')};
  }).sort((a,b)=>a.timestampMs-b.timestampMs||a.filename.localeCompare(b.filename));
  const captions=input.captions;
  if(captions!==undefined&&captions!==null&&(typeof captions!=='object'||typeof captions.filename!=='string'||typeof captions.content!=='string'))throw new Error('captions must include a filename and text content.');
  let captionBytes=0,cues=[],captionQa=null,captionFile=null;
  if(captions){captionFile={filename:safeName(captions.filename),content:captions.content};captionBytes=enc.encode(captions.content).length;if(captionBytes>REVIEW_PACK_LIMITS.maxCaptionBytes)throw new Error(`Caption file exceeds ${REVIEW_PACK_LIMITS.maxCaptionBytes} bytes.`);const result=cuesFrom(captions.content);cues=result.cues;captionQa=result.qa;}
  const sequence=frames.map(f=>{const m=f.filename.match(/(\d+)(?=\.[^.]+$)/);return m?{filename:f.filename,index:Number(m[1])}:null;});
  const numeric=sequence.filter(Boolean),indexes=numeric.map(x=>x.index).sort((a,b)=>a-b),gaps=[];if(numeric.length===frames.length){for(let n=indexes[0];n<indexes[indexes.length-1];n++)if(!indexes.includes(n))gaps.push(n);}
  const report={schema:'gptenv.media-review-pack.v1',title:typeof input.title==='string'&&input.title.trim()?input.title.trim().slice(0,120):'Media sequence review',frameCount:frames.length,mediaBytes,pixelCount:pixels,dimensionsConsistent:new Set(frames.map(f=>`${f.width}x${f.height}`)).size===1,frames:frames.map(({dataBase64,...f})=>({...f,activeCaptions:cues.filter(c=>f.timestampMs>=c.startMs&&f.timestampMs<c.endMs).map(c=>c.text)})),duplicateFiles:frames.filter(f=>f.duplicateOf).map(f=>({filename:f.filename,duplicateOf:f.duplicateOf})),sequenceGaps:gaps,captions:captionQa,checks:{imageSignatures:'passed',sha256:'computed for every image',duplicateContent:frames.filter(f=>f.duplicateOf).length?'review duplicates':'no byte-identical frames',dimensionConsistency:new Set(frames.map(f=>`${f.width}x${f.height}`)).size===1?'consistent':'mixed dimensions',sequenceNumbering:gaps.length?`missing indexes: ${gaps.join(', ')}`:'no numeric gaps detected'},notes:['These checks compare file bytes, names, image headers and supplied timestamps; they do not judge visual quality or verify frame timing against a video.','Caption matching uses the supplied timestampMs values and SRT/WebVTT cue boundaries.']};
  if(preview)return report;
  const archiveFiles=frames.map(f=>({path:f.path,dataBase64:f.dataBase64}));
  if(captionFile)archiveFiles.push({path:`captions/${captionFile.filename}`,dataBase64:Buffer.from(captionFile.content,'utf8').toString('base64')});
  archiveFiles.push({path:'review/index.html',dataBase64:Buffer.from(reviewHtml(report.title,frames,cues),'utf8').toString('base64')});
  archiveFiles.push({path:'review/report.json',dataBase64:Buffer.from(JSON.stringify(report,null,2),'utf8').toString('base64')});
  return {report,archiveFiles};
}
