import { session } from './lib.mjs';
const s = await session('s5-ritual');
const { page, cap, click, type, smoothScroll } = s;
page.setDefaultTimeout(30000);
await page.goto('http://localhost:3000/', { waitUntil: 'networkidle' });
await smoothScroll(400, 800);
await cap('Verify: a real npm library, last released in 2021');
const input = page.getByPlaceholder('https://github.com/owner/repo');
await type(input, 'https://github.com/darrylwest/simple-node-logger');
await page.waitForTimeout(800);
await click(page.getByRole('button', { name: 'Begin the ritual' }));
await cap('Install, run its tests in a sandbox with no network');
let i = 0;
const t0 = Date.now();
while (Date.now() - t0 < 600000) {
  await page.waitForTimeout(5000);
  if (i++ % 6 === 0) await page.screenshot({ path: (process.env.REC_DIR ?? process.env.HOME + '/.cache/rec') + `/out/s5-${String(i).padStart(3, '0')}.png` });
  const body = await page.locator('body').innerText();
  if (/Verified/.test(body) && /49 of 49|49\/49|49 pass/.test(body)) break;
  if (/UNSAFE|INCONCLUSIVE|Something went wrong|failed to/i.test(body) && Date.now() - t0 > 20000) { await page.screenshot({ path: (process.env.REC_DIR ?? process.env.HOME + '/.cache/rec') + '/out/s5-problem.png' }); break; }
}
await cap('Tests 45 of 49 to 49 of 49. Old and new code agree on every call: Verified');
await page.waitForTimeout(5000);
await page.screenshot({ path: (process.env.REC_DIR ?? process.env.HOME + '/.cache/rec') + '/out/s5-final.png' });
await smoothScroll(600, 1500);
await page.waitForTimeout(4000);
await s.finish();
console.log('done in', Math.round((Date.now() - t0) / 1000), 's');
