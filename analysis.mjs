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
  const risky = resized || recompressed || !metadataPreserved;
  return { format: 'pngspeak', embeddedBytes: n, imagePixels: Number.isFinite(pixels) ? pixels : null, rawRgbaCapacityBytes: Number.isFinite(pixels) ? pixels * 4 : null, dimensionsSet: Number.isFinite(pixels) && pixels > 0, risk: risky ? 'high' : 'low', roundTripSupportedByReference: true, warning: risky ? 'The current reference includes a decoder for its own RGBA PNG output. Resizing, recompression, or metadata removal can damage recovery; validate by decoding and comparing a cryptographic hash.' : 'The current reference includes a decoder for its own RGBA PNG output. Decode the exact PNG and compare a cryptographic hash before relying on recovery.' };
}

export function planMediaTransfer({ inputBytes, gzipRatio = 0.65, frameDelayCs = 30 } = {}) {
  const n = Number(inputBytes);
  const ratio = Number(gzipRatio);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('inputBytes must be a non-negative safe integer.');
  if (!Number.isFinite(ratio) || ratio < 0.05 || ratio > 1) throw new Error('gzipRatio must be between 0.05 and 1.');
  const compressedBytes = Math.ceil(n * ratio);
  const pngSide = Math.ceil(Math.sqrt(Math.ceil(n / 4)));
  const pngPixels = pngSide * pngSide;
  const gif = planGptgif({ inputBytes: n, frameDelayCs });
  const transferMiB = n / (1024 * 1024);
  return {
    inputBytes: n,
    assumedGzipRatio: ratio,
    formats: {
      loaf: { payloadBytes: compressedBytes, hexCharacters: compressedBytes * 2, archive: 'gzip-compressed tar; supports listing/extraction with reference CLI' },
      gptgif: { ...gif, estimatedGifBytes: null, note: 'Animated visual transport; actual GIF bytes depend on image encoding and are not predicted.' },
      pngspeak: { minimumSquareDimensions: `${pngSide}x${pngSide}`, rgbaCapacityBytes: pngPixels * 4, pixelSlackBytes: pngPixels * 4 - n, warning: 'PNG metadata and exact dimensions must survive; validate decoded hash.' },
      direct: { bytes: n, transferMiB: Number(transferMiB.toFixed(3)), note: 'Usually simplest for ordinary file transfer; use these encodings when text transport, checksums, or visual embedding is required.' }
    },
    recommendation: n <= 256 * 1024 ? 'For small text-channel payloads, compare LoaF and PNGSpeak; choose gptgif only when a visual artifact is useful.' : 'Prefer direct binary transfer or LoaF when a text-only channel is required; gptgif will need many full-size frames.',
    assumptions: ['Compression is an estimate supplied by the caller.', 'No source bytes were uploaded, transformed, or stored.']
  };
}

export function recommendContainer({ inputBytes, needsExtraction = true, visualArtifact = false, wantsTextTransport = true } = {}) {
  const n = Number(inputBytes);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('inputBytes must be a non-negative safe integer.');
  if (visualArtifact) return { recommendation: 'gptgif', why: 'The user requested a visual animated artifact; the reference format renders hexadecimal glyphs frame by frame.', caveat: 'Large raster and frame count; validate a local round trip.' };
  if (needsExtraction) return { recommendation: 'LoaF', why: 'The format is designed to carry a tar.gz archive with a SHA-256 integrity label and has a documented extraction workflow.', caveat: 'Hex encoding roughly doubles the compressed archive representation.' };
  if (wantsTextTransport) return { recommendation: 'LoaF', why: 'Single-line hexadecimal payload supports text-only transport and includes an integrity checksum.', caveat: 'This does not encrypt or compress plain text beyond the tar.gz container.' };
  return { recommendation: 'Keep original bytes', why: 'No need to wrap a file when native transfer is available.', caveat: 'Use authenticated transport and independent checksums.' };
}

export function makeLocalRecipe({ format, operation = 'encode', inputPath = 'input.bin', outputPath = 'output' } = {}) {
  const q = s => `'${String(s).replaceAll("'", "'\\''")}'`;
  if (!['encode', 'decode'].includes(operation)) throw new Error('operation must be encode or decode.');
  if (format === 'loaf') return operation === 'decode'
    ? { commands: [`./loaf.sh verify ${q(inputPath)}`, `mkdir -p ${q(outputPath)} && ./loaf.sh x ${q(inputPath)} ${q(outputPath)}`], note: 'Run only in the local gptenv/loaf checkout. Inspect archive paths and extract untrusted archives in a disposable directory.' }
    : { commands: [`./loaf.sh c ${q(inputPath)} ${q(outputPath + '.loaf')}`, `./loaf.sh verify ${q(outputPath + '.loaf')}`], note: 'Run in the local gptenv/loaf checkout and retain the SHA-256 verification result.' };
  if (format === 'gptgif') return operation === 'decode'
    ? { commands: [`python3 gptungif.py < ${q(inputPath)} > ${q(outputPath + '.decoded.gz')}`, `gzip -t ${q(outputPath + '.decoded.gz')}`], note: 'Run in the gptenv/gptgif checkout with its Python, Pillow, NumPy and scikit-learn dependencies. Compare decoded bytes with the expected payload hash.' }
    : { commands: [`make -C gptgif`, `./gptgif cf ${q(outputPath + '.gptgif.gif')} ${q(inputPath)}`], note: 'Run in the gptenv/gptgif checkout. The encoder converts bytes to hex glyphs in animated GIF frames; validate decoding locally.' };
  if (format === 'pngspeak') return operation === 'decode'
    ? { commands: [`./pngspeak -d < ${q(inputPath)} > ${q(outputPath + '.decoded')}`], note: 'The current public reference implements PNGSpeak decoding. Compare recovered bytes to the original: resizing, recompression, or missing length metadata can prevent an exact round trip.' }
    : { commands: [`./pngspeak -e < ${q(inputPath)} > ${q(outputPath + '.png')}`, `./pngspeak -d < ${q(outputPath + '.png')} > ${q(outputPath + '.decoded')}`, `cmp -- ${q(inputPath)} ${q(outputPath + '.decoded')}`], note: 'The current public reference implements PNGSpeak decoding. Compare recovered bytes to the original: resizing, recompression, or missing length metadata can prevent an exact round trip.' };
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
