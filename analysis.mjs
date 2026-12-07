import { createHash } from 'node:crypto';

const LOAF = /^SHA256\(-\)=([0-9a-f]{64}) ([0-9a-f]*)$/;
export function inspectLoaf(value) {
  const input = String(value ?? '').trim();
  const match = input.match(LOAF);
  if (!match || match[2].length % 2) return { valid: false, format: 'loaf', reason: 'Expected one line: SHA256(-)=<64 lowercase hex> <hex data>.' };
  const actual = createHash('sha256').update(match[2], 'ascii').digest('hex');
  const checksumValid = actual === match[1];
  return { valid: checksumValid, format: 'loaf', checksumValid, encodedHexCharacters: match[2].length, compressedBytes: match[2].length / 2, estimatedGzipTarBytes: null, note: 'LoaF hashes the ASCII hex payload. Listing files or extracting the gzip/tar requires the local reference toolchain.' };
}

export function planGptgif({ inputBytes, frameWidth = 640, frameHeight = 480, glyphWidth = 8, glyphHeight = 8, frameDelayCs = 30 } = {}) {
  const n = Number(inputBytes);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('inputBytes must be a non-negative safe integer.');
  const charsPerFrame = Math.floor(frameWidth / glyphWidth) * Math.floor(frameHeight / glyphHeight);
  const hexChars = n * 2;
  const frames = Math.max(1, Math.ceil(hexChars / charsPerFrame));
  return { format: 'gptgif', inputBytes: n, width: frameWidth, height: frameHeight, glyphWidth, glyphHeight, charsPerFrame, hexCharacters: hexChars, frames, durationSeconds: frames * frameDelayCs / 100, approximateUncompressedRasterBytes: frames * frameWidth * frameHeight, caveat: 'Planning estimate based on the reference encoder constants; GIF compression, decoder calibration and classifier accuracy affect real size and recovery.' };
}

export function inspectPngspeak({ inputBytes, width, height, metadataPreserved = false, resized = false, recompressed = false } = {}) {
  const n = Number(inputBytes);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('inputBytes must be a non-negative safe integer.');
  const pixels = Number(width) * Number(height);
  return { format: 'pngspeak', embeddedBytes: n, imagePixels: Number.isFinite(pixels) ? pixels : null, rawRgbaCapacityBytes: Number.isFinite(pixels) ? pixels * 4 : null, dimensionsSet: Number.isFinite(pixels) && pixels > 0, risk: resized || recompressed || !metadataPreserved ? 'high' : 'unknown', roundTripSupportedByReference: false, warning: 'The public pngspeak reference explicitly says decoding is not implemented. Do not treat capacity or metadata observations as proof of payload recovery.' };
}

export function recommendContainer({ inputBytes, needsExtraction = true, visualArtifact = false, wantsTextTransport = true } = {}) {
  const n = Number(inputBytes);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('inputBytes must be a non-negative safe integer.');
  if (visualArtifact) return { recommendation: 'gptgif', why: 'The user requested a visual animated artifact; the reference format renders hexadecimal glyphs frame by frame.', caveat: 'Large raster and frame count; validate a local round trip.' };
  if (needsExtraction) return { recommendation: 'LoaF', why: 'The format is designed to carry a tar.gz archive with a SHA-256 integrity label and has a documented extraction workflow.', caveat: 'Hex encoding roughly doubles the compressed archive representation.' };
  if (wantsTextTransport) return { recommendation: 'LoaF', why: 'Single-line hexadecimal payload supports text-only transport and includes an integrity checksum.', caveat: 'This does not encrypt or compress plain text beyond the tar.gz container.' };
  return { recommendation: 'Keep original bytes', why: 'No need to wrap a file when native transfer is available.', caveat: 'Use authenticated transport and independent checksums.' };
}

export function makeLocalRecipe({ format, inputPath = 'input.bin', outputPath = 'output' } = {}) {
  const q = s => `'${String(s).replaceAll("'", "'\\''")}'`;
  if (format === 'loaf') return { commands: [`./loaf.sh c ${q(inputPath)} ${q(outputPath + '.loaf')}`, `./loaf.sh verify ${q(outputPath + '.loaf')}`, `mkdir -p ${q(outputPath + '-unpacked')} && ./loaf.sh x ${q(outputPath + '.loaf')} ${q(outputPath + '-unpacked')}`], note: 'Run only in the local gptenv/loaf checkout. Review archive paths before extracting untrusted content.' };
  if (format === 'gptgif') return { commands: [`make -C gptgif`, `./gptgif cf ${q(outputPath + '.gptgif.gif')} ${q(inputPath)}`, `python3 gptungif.py < ${q(outputPath + '.gptgif.gif')} > ${q(outputPath + '.decoded.gz')}`], note: 'Run in the gptenv/gptgif checkout. Compare the decoder output to the expected gzip stream and retain the input checksum.' };
  if (format === 'pngspeak') return { commands: [`./pngspeak -e -f ${q(inputPath)} > ${q(outputPath + '.png')}`], note: 'Local encode command only. The current reference has no implemented decoder; encoding does not establish recoverability.' };
  throw new Error('format must be loaf, gptgif, or pngspeak.');
}

export function summarizeTranscript({ text, maxCandidates = 12, minChars = 48 } = {}) {
  const value = String(text ?? '').trim();
  if (!value) throw new Error('text is required.');
  const sentences = value.match(/[^.!?\n]+[.!?]?/g) ?? [];
  const ranked = sentences.map((raw, index) => { const s = raw.trim(); const words = s.split(/\s+/).filter(Boolean); const hook = /\b(how|why|never|mistake|secret|first|best|worst|changed|surprising|because)\b/i.test(s); return { index, text: s, wordCount: words.length, score: Math.min(words.length, 28) + (hook ? 12 : 0) + (s.endsWith('?') ? 4 : 0) - Math.max(0, words.length - 35) }; }).filter(s => s.text.length >= minChars).sort((a,b) => b.score-a.score).slice(0, Math.max(1, Math.min(30, Number(maxCandidates)||12)));
  return { candidates: ranked, method: 'Heuristic sentence ranking; no transcription, audio analysis, or engagement prediction.', nextStep: 'Use candidate timestamps from a transcript/SRT to create local editor markers; preview before publishing.' };
}

export function parseVtt(vtt) {
  const lines = String(vtt ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const out=[]; for (let i=0;i<lines.length;i++){ const m=lines[i].match(/(?:(\d{2}:)?\d{2}:\d{2}[.,]\d{3})\s+-->\s+(?:(\d{2}:)?\d{2}:\d{2}[.,]\d{3})/); if(m){ const start=lines[i].split('-->')[0].trim(); const end=lines[i].split('-->')[1].trim().split(/\s+/)[0]; const text=[]; while(i+1<lines.length&&lines[i+1].trim()){i++;text.push(lines[i].replace(/<[^>]*>/g,''));} out.push({start,end,text:text.join(' ')}); } }
  return out;
}

export function generateCreatorPack({ title = '', transcript = '', url = '', platform = 'general' } = {}) {
  const t=String(title).trim(); const source=String(transcript).trim();
  if (!source) throw new Error('transcript is required.');
  const clips=summarizeTranscript({text:source,maxCandidates:8}).candidates;
  const clean=t||'New episode'; const tags=(source.match(/#[\w]+/g)||[]).slice(0,8);
  return { sourceUrl: url || null, title: clean, clips: clips.map((c,i)=>({rank:i+1,hook:c.text,editNotes:'Cut on sentence boundary; preserve the surrounding context; verify exact timecodes in your editor.'})), captions: { youtube:`${clean}\n\n${source.slice(0,700)}${source.length>700?'…':''}`, instagram:`${clean}\n\n${source.slice(0,420)}${source.length>420?'…':''}`, tiktok:`${clean}: ${clips[0]?.text||source.slice(0,180)}`, linkedin:`${clean}\n\n${source.slice(0,600)}${source.length>600?'…':''}` }, tags, platform, rightsReminder:'Use only recordings and source material you own or are authorized to republish. Re-check platform rules and claims before posting.' };
}
