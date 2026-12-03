import { session } from './lib.mjs';
const s = await session('s9-end');
const { page } = s;
const html = `<html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 30%,#2a1747,#0a0812);color:#fff;font-family:Georgia,serif;text-align:center">
<div style="font-size:84px;color:#ff8a1f">Reap</div>
<div style="font-size:34px;margin-top:10px">Scan. Revive. Verify.</div>
<div style="font:600 28px -apple-system,system-ui,sans-serif;margin-top:46px;color:#d9c8ff">reap-web-live.vercel.app</div>
<div style="font:600 24px -apple-system,system-ui,sans-serif;margin-top:12px;color:#bba9e8">github.com/Ankii1510/reap</div>
<div style="font-size:30px;margin-top:46px;color:#ff8a1f">Raise the dead. Reap the rest.</div></body></html>`;
await page.goto('data:text/html,' + encodeURIComponent(html));
await page.waitForTimeout(7000);
await s.finish();
