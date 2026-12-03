import { chromium } from 'playwright';
import { mkdirSync, renameSync, readdirSync } from 'node:fs';

export const OUT = (process.env.REC_DIR ?? process.env.HOME + '/.cache/rec') + '/out';
mkdirSync(OUT, { recursive: true });

const INIT = `
(() => {
  const css = document.createElement('style');
  css.textContent = \`
    html { zoom: 1.1; }
    nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button], #__next-build-watcher { display: none !important; }
    #__cap { position: fixed; left: 50%; top: 58px; transform: translateX(-50%); max-width: 74%; z-index: 2147483647;
      background: rgba(10,8,18,.92); color: #fff; font: 600 22px/1.35 -apple-system, system-ui, sans-serif; padding: 12px 22px;
      border-radius: 14px; border: 2px solid #ff8a1f; text-align: center; transition: opacity .25s; pointer-events: none; zoom: 0.909; }
    #__cur { position: fixed; width: 22px; height: 22px; border-radius: 50%; background: rgba(255,138,31,.85); border: 2px solid #fff;
      z-index: 2147483647; pointer-events: none; transform: translate(-50%, -50%); transition: left .05s linear, top .05s linear; zoom: 0.909; }
  \`;
  const mount = () => {
    document.documentElement.appendChild(css);
    const cap = document.createElement('div'); cap.id = '__cap'; cap.style.opacity = '0'; document.documentElement.appendChild(cap);
    const cur = document.createElement('div'); cur.id = '__cur'; cur.style.left = '-50px'; cur.style.top = '-50px'; document.documentElement.appendChild(cur);
    window.addEventListener('mousemove', (e) => { cur.style.left = e.clientX / 1.1 * 1.0 + 'px'; cur.style.top = e.clientY / 1.1 * 1.0 + 'px'; }, true);
  };
  if (document.documentElement) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
`;

export async function session(name, opts = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: `${OUT}/${name}-raw`, size: { width: 1280, height: 720 } },
    locale: 'en-US',
    ...(opts.storageState ? { storageState: opts.storageState } : {}),
  });
  await context.addInitScript(INIT);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const cap = async (text) => {
    await page.evaluate((t) => { const c = document.getElementById('__cap'); if (!c) return; if (t) { c.textContent = t; c.style.opacity = '1'; } else c.style.opacity = '0'; }, text).catch(() => {});
  };
  const move = async (locator, steps = 25) => {
    const box = await locator.boundingBox();
    if (!box) return;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
  };
  const click = async (locator) => { await locator.scrollIntoViewIfNeeded(); await move(locator); await page.waitForTimeout(350); await locator.click(); };
  const type = async (locator, text) => { await click(locator); await locator.pressSequentially(text, { delay: 45 }); };
  const smoothScroll = async (y, ms = 1200) => {
    await page.evaluate(async ([target, dur]) => {
      const start = window.scrollY; const t0 = performance.now();
      await new Promise((res) => { const step = (t) => { const k = Math.min(1, (t - t0) / dur); const e = k < .5 ? 2*k*k : 1 - Math.pow(-2*k + 2, 2) / 2; window.scrollTo(0, start + (target - start) * e); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
    }, [y, ms]);
  };
  const finish = async () => {
    const video = page.video();
    await context.close();
    await browser.close();
    const path = await video.path();
    const dest = `${OUT}/${name}.webm`;
    renameSync(path, dest);
    return dest;
  };
  return { page, cap, move, click, type, smoothScroll, finish };
}
