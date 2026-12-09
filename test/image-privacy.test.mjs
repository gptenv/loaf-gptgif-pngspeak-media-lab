import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { cleanImagePrivacyPack, cleanImagePrivacySample, previewImagePrivacyPack, stripImageMetadata } from '../image-privacy.mjs';

const enc=new TextEncoder();
const cat=(...parts)=>{const n=parts.reduce((s,p)=>s+p.length,0),out=new Uint8Array(n);let offset=0;for(const p of parts){out.set(p,offset);offset+=p.length;}return out;};
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return(c^0xffffffff)>>>0;}
function u32(n){return Uint8Array.of(n>>>24,(n>>>16)&255,(n>>>8)&255,n&255);}
function le32(n){return Uint8Array.of(n&255,(n>>>8)&255,(n>>>16)&255,n>>>24);}
function pngChunk(type,data){const t=enc.encode(type),crc=crc32(cat(t,data));return cat(u32(data.length),t,data,u32(crc));}
function pngFixture(){const sig=Uint8Array.from([137,80,78,71,13,10,26,10]);const ihdr=Uint8Array.from([0,0,0,1,0,0,0,1,8,6,0,0,0]);const row=deflateSync(Buffer.from([0,255,0,0,255]));return cat(sig,pngChunk('IHDR',ihdr),pngChunk('tEXt',enc.encode('Comment\0GPS: 123')),pngChunk('eXIf',enc.encode('fake exif')),pngChunk('IDAT',row),pngChunk('IEND',new Uint8Array()));}
function jpegSegment(marker,data){return cat(Uint8Array.of(255,marker,(data.length+2)>>>8,(data.length+2)&255),data);}
function jpegFixture(){const frame=Uint8Array.of(8,0,1,0,1,1,1,0x11,0),sos=Uint8Array.of(1,1,0,0,63,0),scan=Uint8Array.of(17,255,0,34,255,208,51);return cat(Uint8Array.of(255,216),jpegSegment(192,frame),jpegSegment(225,enc.encode('Exif\0\0GPS secret')),jpegSegment(237,enc.encode('Photoshop 3.0\0IPTC private')),jpegSegment(254,enc.encode('GPS comment')),jpegSegment(218,sos),scan,Uint8Array.of(255,217));}
function webpChunk(id,data){return cat(enc.encode(id),le32(data.length),data,data.length&1?Uint8Array.of(0):new Uint8Array());}
function webpFixture(){const extended=Uint8Array.of(0x0c,0,0,0,0,0,0,0,0,0);const body=cat(webpChunk('VP8X',extended),webpChunk('EXIF',enc.encode('GPS secret')),webpChunk('XMP ',enc.encode('<xmp/>')),webpChunk('VP8L',Uint8Array.of(0x2f,1,2,3,4)));return cat(enc.encode('RIFF'),le32(body.length+4),enc.encode('WEBP'),body);}
const b64=bytes=>Buffer.from(bytes).toString('base64');
const from64=text=>Uint8Array.from(Buffer.from(text,'base64'));

test('JPEG scrub removes EXIF, IPTC and comments while retaining scan bytes exactly',()=>{
  const input=jpegFixture(),result=stripImageMetadata(input);
  assert.equal(result.format,'jpeg');
  assert.deepEqual(result.removed.map(x=>x.type),['JPEG APP1 EXIF/XMP metadata','JPEG APP13 Photoshop/IPTC metadata','JPEG COM comment metadata']);
  assert.ok(Buffer.from(result.bytes).includes(Buffer.from([17,255,0,34,255,208,51])));
  assert.ok(!Buffer.from(result.bytes).includes(Buffer.from('GPS secret')));
  const tailed=stripImageMetadata(cat(input,enc.encode('trailing private data')));assert.equal(tailed.removed.at(-1).type,'JPEG trailing post-EOI data');assert.ok(!Buffer.from(tailed.bytes).includes(Buffer.from('trailing private data')));
});

test('PNG scrub removes identifying chunks and preserves valid image data and chunk CRCs',()=>{
  const input=pngFixture(),result=stripImageMetadata(input);let p=8,idat;
  const types=[];while(p<result.bytes.length){const n=((result.bytes[p]<<24)|(result.bytes[p+1]<<16)|(result.bytes[p+2]<<8)|result.bytes[p+3])>>>0;const type=String.fromCharCode(...result.bytes.subarray(p+4,p+8));const data=result.bytes.subarray(p+8,p+8+n);const expected=((result.bytes[p+8+n]<<24)|(result.bytes[p+9+n]<<16)|(result.bytes[p+10+n]<<8)|result.bytes[p+11+n])>>>0;assert.equal(crc32(cat(enc.encode(type),data)),expected);types.push(type);if(type==='IDAT')idat=new Uint8Array(data);p+=n+12;}
  assert.deepEqual(result.removed.map(x=>x.type),['PNG tEXt metadata','PNG eXIf metadata']);
  assert.deepEqual(types,['IHDR','IDAT','IEND']);
  assert.deepEqual(Buffer.from(idat),deflateSync(Buffer.from([0,255,0,0,255])));
});

test('WebP scrub removes EXIF/XMP, fixes extended flags, and preserves VP8L bytes',()=>{
  const input=webpFixture(),result=stripImageMetadata(input),out=result.bytes;
  assert.equal(result.format,'webp');assert.equal(((out[4]|(out[5]<<8)|(out[6]<<16)|(out[7]<<24))>>>0)+8,out.length);
  assert.ok(!Buffer.from(out).includes(Buffer.from('EXIF')));assert.ok(!Buffer.from(out).includes(Buffer.from('XMP ')));
  assert.equal(out[20]&0x0c,0);assert.ok(Buffer.from(out).includes(Buffer.from([0x2f,1,2,3,4])));
});

test('preview stays report-only and the free cleaner returns one lossless sample',async()=>{
  const source=jpegFixture(),file={filename:'family-photo.jpg',dataBase64:b64(source)};
  const preview=await previewImagePrivacyPack([file]);assert.equal(preview.files.length,1);assert.equal(preview.files[0].pixelDataChanged,false);assert.equal('cleanedFiles'in preview,false);assert.ok(preview.files[0].sourceSha256!==preview.files[0].cleanSha256);
  const clean=await cleanImagePrivacySample([file]);assert.equal(clean.cleanedFiles.length,1);assert.match(clean.cleanedFiles[0].path,/cleaned\/image-001\.jpg$/);assert.equal(stripImageMetadata(from64(clean.cleanedFiles[0].dataBase64)).removed.length,0);assert.deepEqual(source,jpegFixture());
  await assert.rejects(()=>cleanImagePrivacySample([{dataBase64:b64(new Uint8Array(65_537))}]),/65,536/);
  await assert.rejects(()=>cleanImagePrivacySample([file,file]),/exactly one/);
});

test('privacy pack rejects unsupported images, malformed chunks, and oversized batches',async()=>{
  await assert.rejects(()=>previewImagePrivacyPack([{dataBase64:b64(new Uint8Array([1,2,3]))}]),/Unsupported image/);
  const bad=pngFixture();bad[30]^=1;await assert.rejects(()=>previewImagePrivacyPack([{dataBase64:b64(bad)}]),/CRC mismatch/);
  await assert.rejects(()=>previewImagePrivacyPack(Array.from({length:21},()=>({dataBase64:b64(jpegFixture())}))),/1 to 20/);
  await assert.rejects(()=>previewImagePrivacyPack([{dataBase64:b64(new Uint8Array(2*1024*1024+1))}]),/per-file limit/);
});
