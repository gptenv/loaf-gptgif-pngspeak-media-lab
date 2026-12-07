export const HANDOFF_SCHEMA = 'https://gptenv.github.io/media-handoff-manifest/v1';
const MAX_MANIFEST_FILES = 10_000;

function normalizePath(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Each manifest path must be a non-empty string.');
  const path = value.replaceAll('\\', '/').replace(/^\.\//, '');
  if (path.startsWith('/') || /^[A-Za-z]:\//.test(path) || path.split('/').some(p => p === '..' || p === '')) {
    throw new Error(`Unsafe relative manifest path: ${value}`);
  }
  return path;
}

function indexManifest(manifest, label) {
  if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.files)) throw new Error(`${label} must contain a files array.`);
  if (manifest.schema && manifest.schema !== HANDOFF_SCHEMA) throw new Error(`${label} schema is not supported.`);
  if (manifest.files.length > MAX_MANIFEST_FILES) throw new Error(`${label} has more than ${MAX_MANIFEST_FILES} entries.`);
  const byPath = new Map();
  const issues = [];
  for (const file of manifest.files) {
    const path = normalizePath(file.path);
    if (path.split('/').some(p => p === '.')) throw new Error(`Non-canonical relative path: ${path}`);
    if (byPath.has(path)) { issues.push({path,reason:'duplicate-path-entry'}); continue; }
    if (!Number.isSafeInteger(file.size) || file.size < 0) throw new Error(`${label} has invalid size for ${path}.`);
    if (typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error(`${label} has invalid SHA-256 for ${path}.`);
    byPath.set(path, {path,size:file.size,sha256:file.sha256});
  }
  return {byPath,issues};
}

function duplicateGroups(files) {
  const byHash = new Map();
  for (const file of files) {
    if (!byHash.has(file.sha256)) byHash.set(file.sha256, []);
    byHash.get(file.sha256).push(file.path);
  }
  return [...byHash.entries()].filter(([,paths])=>paths.length>1).map(([sha256,paths])=>({sha256,paths:paths.sort()}));
}

function byteTotal(files) {
  const total=files.reduce((n,f)=>n+BigInt(f.size),0n);
  return total<=BigInt(Number.MAX_SAFE_INTEGER)?Number(total):total.toString();
}

export function compareHandoffManifests(expected, received) {
  const left=indexManifest(expected,'Expected manifest'),right=indexManifest(received,'Received manifest');
  const missing=[],extra=[],modified=[];
  for(const [path,oldFile] of left.byPath){const newFile=right.byPath.get(path);if(!newFile){missing.push(path);continue;}if(oldFile.size!==newFile.size||oldFile.sha256!==newFile.sha256)modified.push({path,expected:{size:oldFile.size,sha256:oldFile.sha256},received:{size:newFile.size,sha256:newFile.sha256}});}
  for(const path of right.byPath.keys())if(!left.byPath.has(path))extra.push(path);
  missing.sort();extra.sort();modified.sort((a,b)=>a.path.localeCompare(b.path));
  const expectedByHash=new Map(),receivedByHash=new Map();
  for(const path of missing){const file=left.byPath.get(path);if(!expectedByHash.has(file.sha256))expectedByHash.set(file.sha256,[]);expectedByHash.get(file.sha256).push(file);}
  for(const path of extra){const file=right.byPath.get(path);if(!receivedByHash.has(file.sha256))receivedByHash.set(file.sha256,[]);receivedByHash.get(file.sha256).push(file);}
  const exactContentMoves=[],ambiguousContentMoves=[],inconsistentContentMatches=[];
  for(const [sha256,expectedFiles] of expectedByHash){
    const receivedFiles=receivedByHash.get(sha256);if(!receivedFiles)continue;
    if(expectedFiles.length===1&&receivedFiles.length===1){
      if(expectedFiles[0].size===receivedFiles[0].size)exactContentMoves.push({from:expectedFiles[0].path,to:receivedFiles[0].path,size:expectedFiles[0].size,sha256});
      else inconsistentContentMatches.push({from:expectedFiles[0].path,to:receivedFiles[0].path,expectedSize:expectedFiles[0].size,receivedSize:receivedFiles[0].size,sha256});
    }
    else ambiguousContentMoves.push({sha256,expectedPaths:expectedFiles.map(file=>file.path).sort(),receivedPaths:receivedFiles.map(file=>file.path).sort()});
  }
  exactContentMoves.sort((a,b)=>a.from.localeCompare(b.from));ambiguousContentMoves.sort((a,b)=>a.sha256.localeCompare(b.sha256));inconsistentContentMatches.sort((a,b)=>a.from.localeCompare(b.from));
  const expectedFiles=[...left.byPath.values()],receivedFiles=[...right.byPath.values()];
  const expectedBytes=byteTotal(expectedFiles),receivedBytes=byteTotal(receivedFiles);
  return {ok:missing.length===0&&extra.length===0&&modified.length===0&&left.issues.length===0&&right.issues.length===0,expected:{files:expectedFiles.length,bytes:expectedBytes,duplicateContent:duplicateGroups(expectedFiles)},received:{files:receivedFiles.length,bytes:receivedBytes,duplicateContent:duplicateGroups(receivedFiles)},missing,extra,modified,exactContentMoves,ambiguousContentMoves,inconsistentContentMatches,moveDetection:'A move suggestion requires a unique unmatched SHA-256 and matching size on both sides. It is an exact-content match, not proof of file identity; ambiguous duplicates require manual review.',manifestIssues:{expected:left.issues,received:right.issues},privacy:'Only manifest metadata was compared. File bytes were not uploaded or opened by this tool.'};
}

export function validateHandoffManifest(manifest) {
  const {byPath,issues}=indexManifest(manifest,'Manifest');
  return {schema:manifest.schema||HANDOFF_SCHEMA,root:manifest.root||null,createdAt:manifest.createdAt||null,files:[...byPath.values()].sort((a,b)=>a.path.localeCompare(b.path)),duplicatePaths:issues,totalBytes:byteTotal([...byPath.values()])};
}
