import { createHash } from 'node:crypto';
import { compareHandoffManifests, validateHandoffManifest } from './handoff.mjs';
import { auditCaptionBatch } from './caption-audit.mjs';
import { buildVerifiedMediaCapsule } from './media-capsule.mjs';

const digest = value => createHash('sha256').update(value, 'utf8').digest('hex');

/** Compare sender/receiver manifests, lint supplied captions, and package a compact evidence capsule. */
export async function buildReleaseHandoffAudit({ expected, received, captions = [], title = 'Release handoff audit', format = 'pngspeak' } = {}) {
  if (!Array.isArray(captions) || captions.length > 20) throw new Error('captions must be an array of at most 20 SRT or WebVTT files.');
  const expectedManifest = validateHandoffManifest(expected);
  const receivedManifest = validateHandoffManifest(received);
  // Compare the original inputs so duplicate-path entries remain visible as manifest issues.
  const handoff = compareHandoffManifests(expected, received);
  const captionReport = captions.length ? auditCaptionBatch({ files: captions }) : null;
  const evidence = {
    schema: 'gptenv-release-handoff-audit-v1',
    createdAt: new Date().toISOString(),
    title,
    handoff,
    captions: captionReport ? {
      fileCount: captionReport.fileCount,
      totalCueCount: captionReport.totalCueCount,
      totalDurationMs: captionReport.totalDurationMs,
      overlapCount: captionReport.overlapCount,
      files: captionReport.files.map(({ filename, format, bytes, cueCount, durationMs, overlapCount, emptyCueCount, fastReadingCueCount, errors, warnings, sourceSha256, outputSha256 }) => ({ filename, format, bytes, cueCount, durationMs, overlapCount, emptyCueCount, fastReadingCueCount, errors, warnings, sourceSha256, outputSha256 })),
      spellCheck: captionReport.spellCheck,
    } : { fileCount: 0, note: 'No captions supplied; caption QA was not performed.' },
    integrity: {
      expectedManifestSha256: digest(JSON.stringify(expectedManifest)),
      receivedManifestSha256: digest(JSON.stringify(receivedManifest)),
      captionSha256: Object.fromEntries(captions.map(file => [file.filename, digest(file.content)])),
    },
    interpretation: handoff.ok && !captionReport?.files.some(file => file.errors.length || file.warnings.length)
      ? 'Manifest paths and content hashes match, and supplied captions have no heuristic flags.'
      : 'Review the manifest differences and caption flags before accepting this delivery.',
    limitations: ['Manifest matches prove equal file bytes by SHA-256 and size, not that media is playable or editorially correct.', 'Caption timing and reading-rate warnings are heuristics; no spellcheck or audio/video synchronization test is performed.'],
  };
  const capsuleFiles = [{ path: 'release-audit/report.json', dataBase64: Buffer.from(JSON.stringify(evidence, null, 2)).toString('base64') }];
  for (const caption of captions) capsuleFiles.push({ path: `release-audit/captions/${caption.filename}`, dataBase64: Buffer.from(caption.content, 'utf8').toString('base64') });
  const capsule = await buildVerifiedMediaCapsule({ files: capsuleFiles, format, title });
  return { schema: evidence.schema, verified: true, handoffOk: handoff.ok, evidence, capsule };
}
