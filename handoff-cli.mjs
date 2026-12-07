#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compareHandoffManifests, HANDOFF_SCHEMA } from './handoff.mjs';

function parseArgs(argv) {
  const [command,...rest]=argv;const options={exclude:[]};
  if(!command||command==='--help'||command==='-h')return {command:'help'};
  for(let i=0;i<rest.length;i++){
    const key=rest[i];if(key==='--exclude'){if(!rest[i+1])throw new Error('--exclude requires a relative path.');options.exclude.push(rest[++i]);}
    else if(key==='--root'||key==='--manifest'){if(!rest[i+1])throw new Error(`${key} requires a value.`);options[key.slice(2)]=rest[++i];}
    else throw new Error(`Unknown option: ${key}`);
  }
  if(!['create','verify'].includes(command))throw new Error('Usage: node handoff-cli.mjs create|verify --root DIR --manifest FILE [--exclude PATH]');
  if(!options.root||!options.manifest)throw new Error('Both --root DIR and --manifest FILE are required.');
  return {command,...options};
}

async function walk(root,relative='',out=[],warnings=[]) {
  const dir=path.join(root,relative);const entries=await readdir(dir,{withFileTypes:true});
  entries.sort((a,b)=>a.name.localeCompare(b.name));
  for(const entry of entries){const rel=relative?`${relative}/${entry.name}`:entry.name;const full=path.join(root,rel);const info=await lstat(full);
    if(info.isSymbolicLink()){warnings.push({path:rel,reason:'symbolic-link-skipped'});continue;}
    if(info.isDirectory())await walk(root,rel,out,warnings);
    else if(info.isFile())out.push({path:rel,full,size:info.size,mtimeMs:info.mtimeMs,ino:info.ino});
  }
  return {files:out,warnings};
}

async function hashFile(file) {
  const hash=createHash('sha256');let bytes=0;
  for await(const chunk of createReadStream(file.full,{highWaterMark:1024*1024})){hash.update(chunk);bytes+=chunk.length;}
  return {sha256:hash.digest('hex'),bytes};
}

async function buildManifest(root,manifestPath,exclude) {
  const rootReal=path.resolve(root),manifestReal=path.resolve(manifestPath);const walked=await walk(rootReal);
  const excluded=exclude.map(p=>p.replaceAll('\\','/').replace(/^\.\//,''));
  const files=walked.files.filter(file=>path.resolve(file.full)!==manifestReal&&!excluded.some(prefix=>file.path===prefix||file.path.startsWith(`${prefix.replace(/\/$/,'')}/`)));
  const rows=[];
  for(const file of files){const before=await lstat(file.full);if(before.size!==file.size||before.mtimeMs!==file.mtimeMs||before.ino!==file.ino)throw new Error(`${file.path} changed while the project was being scanned; rerun the command.`);const digest=await hashFile(file);const after=await lstat(file.full);if(digest.bytes!==file.size||after.size!==file.size||after.mtimeMs!==file.mtimeMs||after.ino!==file.ino)throw new Error(`${file.path} changed while it was being hashed; rerun the command.`);rows.push({path:file.path.replaceAll('\\','/'),size:digest.bytes,sha256:digest.sha256});}
  return {manifest:{schema:HANDOFF_SCHEMA,createdAt:new Date().toISOString(),root:path.basename(rootReal),files:rows},warnings:walked.warnings};
}

export async function runHandoffCli(argv=process.argv.slice(2)) {
  const options=parseArgs(argv);
  if(options.command==='help')return {exitCode:0,result:'Media handoff manifest CLI\n\nCreate: npm run handoff -- create --root DIR --manifest FILE [--exclude PATH]\nVerify: npm run handoff -- verify --root DIR --manifest FILE [--exclude PATH]\n\nHashes local files in streaming 1 MiB chunks. No file contents are uploaded. Symbolic links are skipped and reported.'};
  const root=path.resolve(options.root),manifestPath=path.resolve(options.manifest);
  if(options.command==='create'){
    const {manifest,warnings}=await buildManifest(root,manifestPath,options.exclude);
    await writeFile(manifestPath,`${JSON.stringify(manifest,null,2)}\n`,{flag:'w'});
    return {exitCode:0,result:{created:manifestPath,files:manifest.files.length,totalBytes:manifest.files.reduce((n,f)=>n+f.size,0),warnings}};
  }
  const expected=JSON.parse(await readFile(manifestPath,'utf8'));
  const {manifest:received,warnings}=await buildManifest(root,manifestPath,options.exclude);
  const comparison=compareHandoffManifests(expected,received);
  return {exitCode:comparison.ok?0:2,result:{...comparison,scanWarnings:warnings}};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  runHandoffCli().then(({exitCode,result})=>{process.stdout.write(`${typeof result==='string'?result:JSON.stringify(result,null,2)}\n`);process.exitCode=exitCode;}).catch(err=>{process.stderr.write(`Handoff error: ${err.message}\n`);process.exitCode=1;});
}
