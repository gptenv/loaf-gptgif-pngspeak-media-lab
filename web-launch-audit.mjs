import { capturePublicPage } from './public-page.mjs';
import { auditShareCard } from './share-card-audit.mjs';
import { buildVisualDiff } from './visual-diff.mjs';

const encodeText = value => btoa(unescape(encodeURIComponent(value)));

/** Build one bounded release-review report from two robots-allowed static page captures. */
export async function buildWebLaunchAudit(input, { pageCapture = capturePublicPage, preview = false, ...captureOptions } = {}) {
  const { beforeUrl, afterUrl, beforeScreenshotBase64, afterScreenshotBase64, threshold } = input || {};
  if (!beforeUrl || !afterUrl) throw new Error('beforeUrl and afterUrl are required.');
  if (Boolean(beforeScreenshotBase64) !== Boolean(afterScreenshotBase64)) throw new Error('beforeScreenshotBase64 and afterScreenshotBase64 must be supplied together.');

  const limitedCapture = async url => pageCapture(url, { ...captureOptions, maxHtmlBytes: Math.min(captureOptions.maxHtmlBytes ?? 32_000, 32_000) });
  const [before, after] = await Promise.all([limitedCapture(beforeUrl), limitedCapture(afterUrl)]);
  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const unique = values => [...new Set((values || []).map(item => typeof item === 'string' ? item : item.url).filter(Boolean))].sort();
  const delta = (left, right) => {
    const a = new Set(unique(left)), b = new Set(unique(right));
    return { added: [...b].filter(item => !a.has(item)), removed: [...a].filter(item => !b.has(item)), unchanged: [...a].filter(item => b.has(item)).length };
  };
  const mediaCaption = after.mediaCaptionAudit || { playerCount: 0, videoCount: 0, audioCount: 0, players: [], scope: 'Static HTML markup indicators only.' };
  const report = {
    schema: 'loaf-web-launch-audit-v1',
    capturedAt: new Date().toISOString(),
    scope: 'Bounded static HTML release comparison plus after-page social metadata and media-caption markup checks. Optional pixel diff uses caller-supplied screenshots. Does not run JavaScript, fetch linked media, assess visual meaning, or predict search or social ranking.',
    before: { url: before.url, title: before.title, description: before.description, headings: before.headings },
    after: { url: after.url, title: after.title, description: after.description, headings: after.headings },
    changes: {
      titleChanged: clean(before.title) !== clean(after.title),
      descriptionChanged: clean(before.description) !== clean(after.description),
      headings: delta(before.headings, after.headings),
      links: delta(before.links, after.links),
      images: delta(before.images, after.images),
      media: delta(before.media, after.media),
    },
    socialCard: auditShareCard(after),
    mediaCaption,
  };

  const beforeHtml = before.archiveFiles?.find(file => file.path === 'page.html')?.dataBase64;
  const afterHtml = after.archiveFiles?.find(file => file.path === 'page.html')?.dataBase64;
  if (!beforeHtml || !afterHtml) throw new Error('Page capture did not include source HTML.');
  const archiveFiles = [
    { path: 'report/web-launch-audit.json', dataBase64: encodeText(JSON.stringify(report, null, 2)) },
    { path: 'before/page.html', dataBase64: beforeHtml },
    { path: 'after/page.html', dataBase64: afterHtml },
  ];
  if (beforeScreenshotBase64) {
    const visual = await buildVisualDiff({ beforeBase64: beforeScreenshotBase64, afterBase64: afterScreenshotBase64, threshold }, { preview });
    report.screenshotDiff = visual.report;
    archiveFiles.push(...visual.archiveFiles);
    archiveFiles[0] = { path: 'report/web-launch-audit.json', dataBase64: encodeText(JSON.stringify(report, null, 2)) };
  }
  return { ...report, archiveFiles };
}

export async function previewWebLaunchAudit(input, options = {}) {
  const { archiveFiles, ...report } = await buildWebLaunchAudit(input, { ...options, preview: true });
  return report;
}
