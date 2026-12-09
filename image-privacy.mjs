const MAX_FILES=20,MAX_FILE_BYTES=2*1024*1024,MAX_TOTAL_BYTES=4*1024*1024;
const PNG=Uint8Array.from([137,80,78,71,13,10,26,10]);
const te=new TextEncoder();
const CRC_TABLE=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=bytes=>{let c=0xffffffff;for(const byte of bytes)c=CRC_TABLE[(c^byte)&255]^(c>>>8);return(c^0xffffffff)>>>0;};
const u32be=(b,p)=>((b[p]<<24)|(b[p+1]<<16)|(b[p+2]<<8)|b[p+3])>>>0;
const u32le=(b,p)=>(b[p]|(b[p+1]<<8)|(b[p+2]<<16)|(b[p+3]<<24))>>>0;
const put32le=(b,p,n)=>{b[p]=n&255;b[p+1]=(n>>>8)&255;b[p+2]=(n>>>16)&255;b[p+3]=(n>>>24)&255;};
function join(parts){const size=parts.reduce((n,p)=>n+p.length,0),out=new Uint8Array(size);let p=0;for(const part of parts){out.set(part,p);p+=part.length;}return out;}
function base64Bytes(value,label){if(typeof value!=='string'||value.length>Math.ceil(MAX_FILE_BYTES/3)*4||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))throw new Error(`${label} must be valid base64 for a file no larger than ${MAX_FILE_BYTES} bytes.`);const raw=atob(value);if(raw.length>MAX_FILE_BYTES)throw new Error(`${label} exceeds the ${MAX_FILE_BYTES}-byte per-file limit.`);return Uint8Array.from(raw,ch=>ch.charCodeAt(0));}
function toBase64(bytes){let out='';for(let p=0;p<bytes.length;p+=0x8000)out+=String.fromCharCode(...bytes.subarray(p,p+0x8000));return btoa(out);}
async function sha256(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');}
function jpeg(bytes){
  if(bytes.length<4||bytes[0]!==0xff||bytes[1]!==0xd8)throw new Error('JPEG file has an invalid SOI marker.');
  const kept=[bytes.subarray(0,2)],removed=[];let p=2,scans=0,seenFrame=false,ended=false;
  while(p<bytes.length){
    if(bytes[p]!==0xff)throw new Error('JPEG marker stream is malformed.');
    const start=p;while(p<bytes.length&&bytes[p]===0xff)p++;if(p>=bytes.length)throw new Error('JPEG marker is truncated.');
    const marker=bytes[p++];
    if(marker===0xd9){kept.push(bytes.subarray(start,p));if(p<bytes.length)removed.push({type:'JPEG trailing post-EOI data',bytes:bytes.length-p});ended=true;break;}
    if(marker===0x00||marker===0xd8||(marker>=0xd0&&marker<=0xd7)||marker===0x01){kept.push(bytes.subarray(start,p));continue;}
    if(p+2>bytes.length)throw new Error('JPEG segment length is truncated.');const length=(bytes[p]<<8)|bytes[p+1];if(length<2||p+length>bytes.length)throw new Error('JPEG segment length is invalid.');
    const end=p+length,segment=bytes.subarray(start,end);if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){if(length<8)throw new Error('JPEG frame header is truncated.');seenFrame=true;}
    const type=marker===0xe1?'JPEG APP1 EXIF/XMP metadata':marker===0xed?'JPEG APP13 Photoshop/IPTC metadata':'JPEG COM comment metadata',isMetadata=marker===0xe1||marker===0xed||marker===0xfe;
    if(isMetadata)removed.push({type,bytes:segment.length});else kept.push(segment);
    p=end;
    if(marker===0xda){scans++;const scanStart=p;let boundary=false;while(p<bytes.length){if(bytes[p]!==0xff){p++;continue;}let q=p+1;while(q<bytes.length&&bytes[q]===0xff)q++;if(q>=bytes.length)throw new Error('JPEG entropy scan is truncated.');const next=bytes[q];if(next===0x00||(next>=0xd0&&next<=0xd7)||next===0x01){p=q+1;continue;}kept.push(bytes.subarray(scanStart,p));p=p;boundary=true;break;}if(!boundary)throw new Error('JPEG entropy scan has no terminating marker.');}
  }
  if(!ended||scans===0||!seenFrame)throw new Error('JPEG is missing a frame, image scan, or EOI marker.');
  return{format:'jpeg',bytes:join(kept),removed};
}
function png(bytes){
  if(bytes.length<45||!PNG.every((b,i)=>bytes[i]===b))throw new Error('PNG signature or minimum chunk data is invalid.');
  const kept=[bytes.subarray(0,8)],removed=[];let p=8,seenHeader=false,seenData=false,idatClosed=false,ended=false;
  const strip=new Set(['eXIf','tEXt','zTXt','iTXt','tIME']);
  while(p+12<=bytes.length){const start=p,n=u32be(bytes,p);p+=4;if(n>MAX_FILE_BYTES||p+n+8>bytes.length)throw new Error('PNG chunk length is invalid.');const type=String.fromCharCode(...bytes.subarray(p,p+4));const typeBytes=bytes.subarray(p,p+4);p+=4;const data=bytes.subarray(p,p+n);p+=n;const expected=u32be(bytes,p);p+=4;if(!/^[A-Za-z]{4}$/.test(type))throw new Error('PNG chunk type is invalid.');if(crc32(join([typeBytes,data]))!==expected)throw new Error(`PNG ${type} chunk CRC mismatch.`);if(!seenHeader&&type!=='IHDR')throw new Error('PNG does not start with IHDR.');if(type==='IHDR'){if(seenHeader||n!==13||u32be(data,0)===0||u32be(data,4)===0)throw new Error('PNG IHDR dimensions, count, or length are invalid.');seenHeader=true;}if(type==='IDAT'){if(idatClosed)throw new Error('PNG IDAT chunks must be consecutive.');seenData=true;}else if(seenData)idatClosed=true;
    if(strip.has(type))removed.push({type:`PNG ${type} metadata`,bytes:n+12});else kept.push(bytes.subarray(start,p));
    if(type==='IEND'){if(n!==0)throw new Error('PNG IEND chunk is invalid.');ended=true;if(p!==bytes.length)throw new Error('PNG has trailing bytes after IEND.');break;}
  }
  if(!seenHeader||!seenData||!ended)throw new Error('PNG is missing required IHDR, IDAT, or IEND chunks.');
  return{format:'png',bytes:join(kept),removed};
}
function webp(bytes){
  if(bytes.length<20||String.fromCharCode(...bytes.subarray(0,4))!=='RIFF'||String.fromCharCode(...bytes.subarray(8,12))!=='WEBP')throw new Error('WebP RIFF signature is invalid.');
  const riffSize=u32le(bytes,4);if(riffSize+8!==bytes.length)throw new Error('WebP RIFF size does not match its input length.');
  const chunks=[],removed=[];let p=12,hasImage=false,extended=null;
  while(p<bytes.length){if(p+8>bytes.length)throw new Error('WebP chunk header is truncated.');const start=p,id=String.fromCharCode(...bytes.subarray(p,p+4)),size=u32le(bytes,p+4),end=p+8+size,padded=end+(size&1);if(end>bytes.length||padded>bytes.length)throw new Error(`WebP ${id} chunk length is invalid.`);const data=bytes.subarray(p+8,end);if(id==='VP8 '||id==='VP8L')hasImage=true;if(id==='VP8X'){if(size<10)throw new Error('WebP VP8X header is truncated.');extended={index:chunks.length,data:new Uint8Array(data)};}
    if(id==='EXIF'||id==='XMP '){removed.push({type:`WebP ${id.trim()} metadata`,bytes:padded-start});}else chunks.push({id,data:new Uint8Array(data),raw:bytes.subarray(start,padded)});
    p=padded;
  }
  if(!hasImage)throw new Error('WebP does not contain a VP8 or VP8L image chunk.');
  if(extended&&removed.length){const keptExtended=chunks.find(c=>c.id==='VP8X');if(keptExtended)keptExtended.data[0]&=~0x0c;}
  const body=[];for(const item of chunks){if(item.id==='VP8X'&&extended&&removed.length){const header=new Uint8Array(8);header.set(te.encode('VP8X'));put32le(header,4,item.data.length);body.push(header,item.data,item.data.length&1?new Uint8Array(1):new Uint8Array());}else body.push(item.raw);}
  const payload=join(body),head=new Uint8Array(12);head.set(te.encode('RIFF'));put32le(head,4,payload.length+4);head.set(te.encode('WEBP'),8);
  return{format:'webp',bytes:join([head,payload]),removed};
}
export function stripImageMetadata(input){const bytes=input instanceof Uint8Array?input:new Uint8Array(input);if(bytes.length===0||bytes.length>MAX_FILE_BYTES)throw new Error(`Image bytes must be between 1 and ${MAX_FILE_BYTES}.`);if(bytes.length>=2&&bytes[0]===0xff&&bytes[1]===0xd8)return jpeg(bytes);if(bytes.length>=8&&PNG.every((b,i)=>bytes[i]===b))return png(bytes);if(bytes.length>=12&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF')return webp(bytes);throw new Error('Unsupported image format. Supported formats are JPEG, PNG, and WebP.');}
export async function previewImagePrivacyPack(files){return processImagePrivacyPack(files,false);}
export async function cleanImagePrivacyPack(files){return processImagePrivacyPack(files,true);}
export async function cleanImagePrivacySample(files){if(!Array.isArray(files)||files.length!==1)throw new Error('The free sample accepts exactly one image.');const source=base64Bytes(files[0]?.dataBase64,'Sample image');if(source.length>64*1024)throw new Error('The free sample is limited to one image up to 65,536 bytes.');return cleanImagePrivacyPack(files);}
async function processImagePrivacyPack(files,includeFiles){
  if(!Array.isArray(files)||files.length<1||files.length>MAX_FILES)throw new Error(`Provide 1 to ${MAX_FILES} image files.`);
  let total=0;const items=[];
  for(let index=0;index<files.length;index++){
    const entry=files[index];const name=typeof entry?.filename==='string'?entry.filename.slice(0,200):`image-${index+1}`;const source=base64Bytes(entry?.dataBase64,`Image ${index+1}`);total+=source.length;if(total>MAX_TOTAL_BYTES)throw new Error(`Image pack exceeds the ${MAX_TOTAL_BYTES}-byte total limit.`);
    const result=stripImageMetadata(source),sourceSha256=await sha256(source),cleanSha256=await sha256(result.bytes);const metadataRemoved=result.removed.reduce((sum,item)=>sum+item.bytes,0);const item={filename:name,format:result.format,sourceBytes:source.length,cleanBytes:result.bytes.length,sourceSha256,cleanSha256,metadataRemoved:result.removed,pixelDataChanged:false,lossless:true};
    if(includeFiles)item.dataBase64=toBase64(result.bytes);
    items.push(item);
  }
  const result={files:items,fileCount:items.length,totalSourceBytes:total,totalCleanBytes:items.reduce((sum,item)=>sum+item.cleanBytes,0),metadataChunkCount:items.reduce((sum,item)=>sum+item.metadataRemoved.length,0),removedBytes:items.reduce((sum,item)=>sum+item.metadataRemoved.reduce((n,x)=>n+x.bytes,0),0),imageDataRecompressed:false,privacyScope:'Removes JPEG APP1, APP13, and COM segments, PNG EXIF/text/timestamp chunks, and WebP EXIF/XMP chunks. Other metadata containers may remain; verify the returned per-file report before sharing.'};
  return includeFiles?{...result,cleanedFiles:items.map((item,index)=>({path:`cleaned/image-${String(index+1).padStart(3,'0')}.${item.format==='jpeg'?'jpg':item.format}`,dataBase64:item.dataBase64,sha256:item.cleanSha256})),files:items.map(({dataBase64,...item})=>item)}:result;
}
export const IMAGE_PRIVACY_LIMITS={maxFiles:MAX_FILES,maxFileBytes:MAX_FILE_BYTES,maxTotalBytes:MAX_TOTAL_BYTES};
