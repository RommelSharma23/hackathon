// Captures the Template Configuration screens for the video, filled in with the water-bill
// sample from samples/manual-test. It never submits the form: every POST is blocked, so nothing
// is written to the database.
// Usage: node scripts/capture-config.mjs [baseUrl]   (app running, sign-in off)
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:3000';
const out = fileURLToPath(new URL('../public/assets/', import.meta.url));
const samples = fileURLToPath(new URL('../../samples/manual-test/', import.meta.url));
const text = (f) => readFileSync(samples + f, 'utf8').trimEnd();
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));

const hideDevOverlay = () => page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
async function snap(name, opts = {}) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}${name}.png`, ...opts });
  console.log('saved', name);
}

await page.goto(`${base}/flow-design`, { waitUntil: 'networkidle' });
await hideDevOverlay();
await snap('config-list');

await page.goto(`${base}/flow-design/new`, { waitUntil: 'networkidle' });
await hideDevOverlay();
const pick = page.locator('select[name=client_id]');
const newOpt = await pick.locator('option').filter({ hasText: /new client/i }).first().getAttribute('value').catch(() => null);
if (newOpt !== null) await pick.selectOption(newOpt);
await page.fill('input[name=new_client_name]', 'Manual Test Water');
await page.fill('input[name=template_name]', 'Water bill');
await page.setInputFiles('input[name=file]', samples + '1-water-bill-template.csv');
const delim = page.locator('select[name=delimiter]');
const pipe = await delim.locator('option').filter({ hasText: /pipe/i }).first().getAttribute('value');
await delim.selectOption(pipe);
await page.fill('textarea[name=fields]', text('2-field-settings.txt'));
await page.fill('textarea[name=transformations]', text('3-transformations.txt'));
await page.fill('textarea[name=business_rules]', text('4-business-rules.txt'));
await page.evaluate(() => {
  document.activeElement?.blur();
  // Grow each box to fit its text so no line is scrolled out of view (screenshot only).
  for (const el of document.querySelectorAll('textarea')) {
    if (el.value) { el.rows = el.value.split('\n').length + 1; el.scrollTop = 0; }
  }
});

await page.evaluate(() => window.scrollTo(0, 0));
await snap('config-template');
await page.locator('textarea[name=fields]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
await page.evaluate(() => window.scrollBy(0, -60));
await snap('config-transform');
await page.locator('textarea[name=business_rules]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
await snap('config-rules');
await snap('config-form-full', { fullPage: true });

await browser.close();
