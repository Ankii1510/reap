import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { session } from './lib.mjs';
// 1. log in to the Crew dashboard in a throwaway browser, keep only the session state
const out = execFileSync(process.env.HOME + '/.local/bin/kirocrew', ['token'], { encoding: 'utf8' });
const url = (out.match(/https?:\/\/\S+/) || [])[0];
const b0 = await chromium.launch();
const c0 = await b0.newContext();
const p0 = await c0.newPage();
await p0.goto(url, { waitUntil: 'domcontentloaded' });
await p0.waitForTimeout(4000);
const state = await c0.storageState();
await b0.close();
// 2. record
const s = await session('s7-watch', { storageState: state });
const { page, cap, click, type, smoothScroll } = s;
page.setDefaultTimeout(60000);
await page.goto('https://reap-web-live.vercel.app/', { waitUntil: 'networkidle' });
await page.locator('#watch-title').scrollIntoViewIfNeeded();
await smoothScroll(await page.evaluate(() => window.scrollY) - 40, 300);
await cap('Watch: new problems in old projects, every week');
await page.waitForTimeout(5500);
await cap('A skill for your agent, and an app inside Kiro Crew, written by Kiro Crew');
await page.waitForTimeout(5500);
await page.goto('http://localhost:5476/apps/reap-watch', { waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: 'Run now', exact: true }).waitFor();
await cap('In the Crew dashboard: add repositories');
await page.waitForTimeout(1500);
// start from a clean list so the demo shows a first scan
for (let i = 0; i < 5; i++) {
  const rm = page.getByRole('button', { name: 'Remove', exact: true }).first();
  if (!(await rm.count())) break;
  await rm.click();
  await page.waitForTimeout(900);
}
const input = page.getByPlaceholder('owner/name');
for (const r of ['psf/requests', 'darrylwest/simple-node-logger']) {
  await type(input, r);
  await click(page.getByRole('button', { name: 'Add repository', exact: true }));
  await page.waitForTimeout(1500);
}
await cap('Run now: clone, scan with Reap, compare');
await click(page.getByRole('button', { name: 'Run now', exact: true }));
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(2000);
  const t = await page.locator('body').innerText();
  if (/Last run/.test(t)) break;
}
await page.waitForTimeout(2500);
await cap('First scan: 2 vulnerable dependencies. Every week an agent reads the digest and names the one thing to fix first');
await page.waitForTimeout(3500);
await smoothScroll(520, 1500);
await page.waitForTimeout(4500);
await s.finish();
