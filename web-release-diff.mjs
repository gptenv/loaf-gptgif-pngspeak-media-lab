import { capturePublicPage } from './public-page.mjs';

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const unique = items => [...new Set(items.map(item => typeof item === 'string' ? item : item.url))].sort();
function delta(before, after) {
  const a = new Set(before), b = new Set(after);
  return { added: [...b].filter(x => !a.has(x)), removed: [...a].filter(x => !b.has(x)), unchanged: [...a].filter(x => b.has(x)).length };
}

/** Compare two public HTML releases, respecting each origin's robots.txt rules. */
export async function buildWebReleaseDiff({ beforeUrl, afterUrl }, { pageCapture = capturePublicPage, ...options } = {}) {
  if (!beforeUrl || !afterUrl) throw new Error('beforeUrl and afterUrl are required.');
  const captureOptions = { ...options, maxHtmlBytes: Math.min(options.maxHtmlBytes ?? 64000, 64000) };
  const before = await pageCapture(beforeUrl, captureOptions);
  const after = await pageCapture(afterUrl, captureOptions);
  const result = {
    schema: 'loaf-web-release-diff-v1',
    capturedAt: new Date().toISOString(),
    scope: 'Compares static HTML metadata and declared asset URLs from two robots-allowed public pages. It does not render JavaScript or fetch linked assets.',
    before: { url: before.url, title: before.title, description: before.description, headings: before.headings },
    after: { url: after.url, title: after.title, description: after.description, headings: after.headings },
    changes: {
      titleChanged: clean(before.title) !== clean(after.title),
      descriptionChanged: clean(before.description) !== clean(after.description),
      headings: delta(unique(before.headings), unique(after.headings)),
      links: delta(unique(before.links), unique(after.links)),
      images: delta(unique(before.images), unique(after.images)),
      media: delta(unique(before.media), unique(after.media)),
    },
  };
  const json = JSON.stringify(result, null, 2);
  const base64 = value => btoa(unescape(encodeURIComponent(value)));
  const beforeHtml = before.archiveFiles.find(file => file.path === 'page.html')?.dataBase64;
  const afterHtml = after.archiveFiles.find(file => file.path === 'page.html')?.dataBase64;
  if (!beforeHtml || !afterHtml) throw new Error('Page capture did not include source HTML.');
  const archiveFiles = [
    { path: 'report/web-release-diff.json', dataBase64: base64(json) },
    { path: 'before/page.html', dataBase64: beforeHtml },
    { path: 'after/page.html', dataBase64: afterHtml },
  ];
  return { ...result, archiveFiles };
}
