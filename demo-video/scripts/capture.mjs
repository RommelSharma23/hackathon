// Captures 2x retina screenshots of the running app into public/assets/.
// Usage: node scripts/capture.mjs <jobId-at-the-release-step> [baseUrl]
// The app must be running with sign-in off (AUTH_DISABLED=1, not production).
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const job = process.argv[2];
const base = process.argv[3] ?? 'http://localhost:3005';
if (!job) throw new Error('Give the job id that is at the release step.');
const out = new URL('../public/assets/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});

async function shot(path, name, { full = false } = {}) {
  await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}${name}.png`, fullPage: full });
  console.log('saved', name);
}

await shot('/dashboard', 'dashboard');
await shot('/dashboard', 'dashboard-full', { full: true });
await shot(`/jobs/${job}/summary`, 'summary');
await shot(`/jobs/${job}/preview`, 'preview');
await shot(`/jobs/${job}/release`, 'release');

// Release it, holding what failed, so the exceptions screens have real held records.
await page.goto(`${base}/jobs/${job}/release`, { waitUntil: 'networkidle' });
if (await page.getByRole('button', { name: 'Release now' }).count()) {
  await page.check('input[name=confirm]');
  await page.getByRole('button', { name: 'Release now' }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/release') || u.searchParams.has('notice'), { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3000);
}
await shot('/exceptions?view=problem', 'exceptions-problem');
await shot('/exceptions', 'exceptions-job');
await shot('/dashboard', 'dashboard-after');
await shot('/inbox', 'inbox');
await shot('/flow-design', 'flow-design');
await browser.close();
