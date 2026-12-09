import { decodeLoafText } from './binary-formats.mjs';
import { parseVtt } from './analysis.mjs';

export async function indexLoafCaptions(content){
  const archive=await decodeLoafText(content);
  const captions=[];
  for(const file of archive.files.filter(entry=>entry.path.toLowerCase().endsWith('.vtt'))){
    const vtt=new TextDecoder('utf-8',{fatal:true}).decode(file.bytes);
    if(!/^\uFEFF?WEBVTT(?:\s|$)/.test(vtt))throw new Error(`LoaF entry ${file.path} has a .vtt filename but no WebVTT header.`);
    const cues=parseVtt(vtt);
    captions.push({path:file.path,size:file.sourceBytes,sha256:file.sha256,cueCount:cues.length,cues,transcriptText:cues.map(cue=>cue.text).join('\n')});
  }
  return {checksumValid:archive.checksumValid,sourceBytes:archive.sourceBytes,fileCount:archive.archiveEntries,captions};
}
