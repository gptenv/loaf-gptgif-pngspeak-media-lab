import { bytesToBase64, decodeLoafText, encodeLoafBundle } from './binary-formats.mjs';

function validateSelector(value,label){
  if(typeof value!=='string'||!value||value.length>512||value.startsWith('/')||value.includes('\\')||value.split('/').some(part=>!part||part==='.'||part==='..'))throw new Error(`${label} must be a safe relative archive path.`);
}

export async function selectLoafFiles(content,{paths=[],directories=[]}={}){
  if(!Array.isArray(paths)||!Array.isArray(directories)||paths.length+directories.length<1||paths.length+directories.length>100)throw new Error('Provide 1 to 100 exact paths and/or directory prefixes.');
  for(const path of paths)validateSelector(path,'Each path');
  for(const path of directories)validateSelector(path,'Each directory');
  if(new Set(paths).size!==paths.length||new Set(directories).size!==directories.length)throw new Error('Selector paths must be unique.');
  const archive=await decodeLoafText(content), available=new Map(archive.files.map(file=>[file.path,file]));
  const selected=new Set();
  for(const path of paths){
    if(!available.has(path))throw new Error(`LoaF archive does not contain the selected file: ${path}`);
    selected.add(path);
  }
  for(const directory of directories){
    const matches=archive.files.filter(file=>file.path.startsWith(`${directory}/`));
    if(matches.length===0)throw new Error(`LoaF archive contains no files under directory: ${directory}`);
    for(const file of matches)selected.add(file.path);
  }
  const entries=[...selected].sort().map(path=>({path,dataBase64:bytesToBase64(available.get(path).bytes)}));
  const bundle=await encodeLoafBundle(entries);
  return {content:bundle.text,checksumValid:true,sourceFiles:archive.files.length,selectedFiles:entries.map(entry=>({path:entry.path,size:available.get(entry.path).sourceBytes,sha256:available.get(entry.path).sha256})),selectedCount:entries.length,sourceBytes:entries.reduce((sum,entry)=>sum+available.get(entry.path).sourceBytes,0),encodedBytes:bundle.encodedBytes,format:'LoaF'};
}
