// Renders the documents served by the in-app Help to PDF files with Microsoft Edge through Playwright.
//   npm run docs:pdf [-- --out dist/docs]
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { documents } from '../server/ehr-ops.mjs';
import { markdownToHtml } from '../ehr/ops.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const outFlag = process.argv.indexOf('--out');
const out = path.resolve(root, outFlag >= 0 ? process.argv[outFlag + 1] : 'dist/docs');
mkdirSync(out, { recursive: true });
const style = 'body{font:11pt/1.45 system-ui,sans-serif;margin:0}table{border-collapse:collapse;width:100%;font-size:9pt}th,td{border:1px solid #bbb;padding:3px 5px;text-align:left;vertical-align:top}code,pre{font:9pt Consolas,monospace}pre{white-space:pre-wrap;background:#f4f4f4;padding:6px}h1,h2,h3{break-after:avoid}tr{break-inside:avoid}';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  for (const document of documents) {
    const markdown = readFileSync(path.join(root, document.file), 'utf8');
    await page.setContent(`<!doctype html><html lang="${document.language}"><meta charset="utf-8"><title>${document.title}</title><style>${style}</style><body>${markdownToHtml(markdown)}</body></html>`);
    const file = path.join(out, `${path.basename(document.file, '.md')}.pdf`);
    await page.pdf({ path: file, format: 'A4', margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' }, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:8px;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
    process.stdout.write(`${file}\n`);
  }
} finally { await browser.close(); }
