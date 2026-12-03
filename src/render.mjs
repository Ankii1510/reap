/**
 * Renderers for digest.md and index.html.
 * A "result" is:
 * { repo, ok, error?, scannedAt?, scan?, cmp?, hadPrevious?, offline?, lastSuccess?, vulnSkipped? }
 */
import { KINDS } from './compare.mjs';

const MAX_LISTED = 20;

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"'`]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;',
  }[c]));
}

/** Make untrusted text safe inside a markdown line. */
export function escapeMd(s) {
  return String(s ?? '').replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|#]/g, (c) => `\\${c}`).trim();
}

function code(s) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return '`' + t.replace(/`/g, "'") + '`';
}

const where = (f) => (f.path ? `${f.path}${f.line ? ':' + f.line : ''}` : '');

export function newVulnCount(r) {
  return r.ok && r.cmp ? r.cmp.new.filter((f) => f.kind === 'vulnerable-dependency').length : 0;
}

function countsLine(r) {
  return KINDS.map((k) => {
    const c = r.cmp.countChange[k];
    const d = r.cmp.firstRun || c.delta === 0 ? '' : ` (${c.delta > 0 ? '+' : ''}${c.delta})`;
    return `${k}: ${c.now}${d}`;
  }).join(', ');
}

export function renderDigest(results, date) {
  const L = [];
  L.push(`# Reap Watch digest, ${date.slice(0, 10)}`, '');
  const failed = results.filter((r) => !r.ok).length;
  L.push(`${results.length} repositories watched, ${failed} failed.`, '');
  L.push('| Repository | Status | Findings | New | Fixed | New vulnerable deps |');
  L.push('| --- | --- | ---: | ---: | ---: | ---: |');
  for (const r of results) {
    if (!r.ok) {
      L.push(`| ${escapeMd(r.repo)} | FAILED | - | - | - | - |`);
    } else {
      const label = r.cmp.firstRun ? 'first seen' : 'compared';
      L.push(`| ${escapeMd(r.repo)} | ${label} | ${r.cmp.total} | ${r.cmp.new.length} | ${r.cmp.fixed.length} | ${newVulnCount(r)} |`);
    }
  }
  L.push('');
  for (const r of results) {
    L.push(`## ${escapeMd(r.repo)}`, '');
    if (!r.ok) {
      L.push(`**Failed:** ${escapeMd(r.error)}`);
      if (r.lastSuccess) L.push(`Last successful run: ${r.lastSuccess}.`);
      L.push('');
      continue;
    }
    L.push(`Scanned ${r.scannedAt}${r.offline ? ' (offline)' : ''}. ${r.cmp.firstRun ? 'First run: no earlier snapshot, every finding is "first seen".' : 'Compared with the previous snapshot.'}`, '');
    L.push(`Counts: ${countsLine(r)}.`, '');
    if (r.vulnSkipped) {
      L.push('**Warning:** the vulnerability check was skipped in this run, so vulnerable dependencies were not checked and none are reported as fixed.', '');
    }
    L.push(`### ${r.cmp.firstRun ? 'First seen' : 'New'} (${r.cmp.new.length})`, '');
    if (!r.cmp.new.length) L.push('Nothing.');
    for (const f of r.cmp.new.slice(0, MAX_LISTED)) {
      let line = `- **${escapeMd(f.kind)}** ${escapeMd(f.title)}`;
      if (where(f)) line += ` (${code(where(f))})`;
      if (f.reason) line += `: ${escapeMd(f.reason)}`;
      if (f.command) line += ` Fix: ${code(f.command)}`;
      if (f.altCommand) line += ` or ${code(f.altCommand)}`;
      L.push(line);
    }
    if (r.cmp.new.length > MAX_LISTED) L.push(`- ... and ${r.cmp.new.length - MAX_LISTED} more (see the snapshot file).`);
    L.push('', `### Fixed (${r.cmp.fixed.length})`, '');
    if (!r.cmp.fixed.length) L.push('Nothing.');
    for (const f of r.cmp.fixed.slice(0, MAX_LISTED)) L.push(`- **${escapeMd(f.kind)}** ${escapeMd(f.title)}${where(f) ? ` (${code(where(f))})` : ''}`);
    if (r.cmp.fixed.length > MAX_LISTED) L.push(`- ... and ${r.cmp.fixed.length - MAX_LISTED} more.`);
    L.push('', `Unchanged: ${r.cmp.unchanged.length}.`, '');
    const st = r.scan.stats ?? {};
    L.push(`Checked: ${st.sourceFiles ?? '?'} source files, ${st.dependencies ?? '?'} dependencies, ${st.skippedFiles ?? '?'} skipped.`, '');
    L.push(`Scan notes: ${r.scan.notes.length ? r.scan.notes.map(escapeMd).join(' ') : 'none.'}`, '');
  }
  L.push('---', '', 'This digest only shows what Reap found in the files it read; it does not prove that a repository is safe, and a repository with no findings may still have problems Reap cannot see.', '');
  return L.join('\n');
}

const CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;padding:16px;background:#14101c;color:#f2ecf7;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:960px;margin:0 auto}
h1{color:#ff9a3c;font-size:1.6rem;margin:.2em 0}
h2,h3{color:#ffb86b}
a{color:#ffd28a}
p,li{color:#f2ecf7}
.muted{color:#cbbfd9}
.table-wrap{overflow-x:auto}
table{border-collapse:collapse;width:100%;background:#1e1830}
th,td{border:1px solid #4a3a66;padding:8px;text-align:left}
th{background:#2d2247;color:#ffd28a}
td.n,th.n{text-align:right}
.bad{color:#ff8080;font-weight:700}
.ok{color:#9be59b}
details{background:#1e1830;border:1px solid #4a3a66;border-radius:8px;margin:12px 0;padding:8px 12px}
summary{cursor:pointer;font-weight:700;color:#ffd28a}
code{background:#2d2247;color:#ffe9c7;padding:1px 5px;border-radius:4px;word-break:break-word}
.warn{background:#3a2a10;border:1px solid #ff9a3c;padding:8px;border-radius:6px}
footer{margin-top:24px;color:#cbbfd9}
`;

export function renderHtml(results, date) {
  const e = escapeHtml;
  const H = [];
  H.push('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">');
  H.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  H.push(`<title>Reap Watch digest, ${e(date.slice(0, 10))}</title><style>${CSS}</style></head><body><main>`);
  H.push(`<h1>Reap Watch</h1><p class="muted">Digest for ${e(date.slice(0, 10))}. ${results.length} repositories, ${results.filter((r) => !r.ok).length} failed.</p>`);
  H.push('<div class="table-wrap"><table><thead><tr><th>Repository</th><th>Status</th><th class="n">Findings</th><th class="n">New</th><th class="n">Fixed</th><th class="n">New vulnerable deps</th></tr></thead><tbody>');
  for (const r of results) {
    if (!r.ok) {
      H.push(`<tr><td>${e(r.repo)}</td><td class="bad">FAILED</td><td class="n">-</td><td class="n">-</td><td class="n">-</td><td class="n">-</td></tr>`);
    } else {
      const v = newVulnCount(r);
      H.push(`<tr><td>${e(r.repo)}</td><td>${r.cmp.firstRun ? 'first seen' : 'compared'}</td><td class="n">${r.cmp.total}</td><td class="n">${r.cmp.new.length}</td><td class="n">${r.cmp.fixed.length}</td><td class="n ${v ? 'bad' : ''}">${v}</td></tr>`);
    }
  }
  H.push('</tbody></table></div>');
  for (const r of results) {
    H.push(`<details${!r.ok || newVulnCount(r) ? ' open' : ''}><summary>${e(r.repo)}</summary>`);
    if (!r.ok) {
      H.push(`<p class="bad">Failed: ${e(r.error)}</p>`);
      if (r.lastSuccess) H.push(`<p class="muted">Last successful run: ${e(r.lastSuccess)}.</p>`);
      H.push('</details>');
      continue;
    }
    H.push(`<p>Scanned ${e(r.scannedAt)}${r.offline ? ' (offline)' : ''}. ${r.cmp.firstRun ? 'First run: every finding is "first seen".' : 'Compared with the previous snapshot.'}</p>`);
    H.push(`<p>Counts: ${e(countsLine(r))}.</p>`);
    if (r.vulnSkipped) H.push('<p class="warn">The vulnerability check was skipped in this run, so vulnerable dependencies were not checked.</p>');
    H.push(`<h3>${r.cmp.firstRun ? 'First seen' : 'New'} (${r.cmp.new.length})</h3>`);
    if (!r.cmp.new.length) H.push('<p>Nothing.</p>');
    else {
      H.push('<ul>');
      for (const f of r.cmp.new.slice(0, MAX_LISTED)) {
        let li = `<li><strong>${e(f.kind)}</strong> ${e(f.title)}`;
        if (where(f)) li += ` (<code>${e(where(f))}</code>)`;
        if (f.reason) li += `: ${e(f.reason)}`;
        if (f.command) li += ` Fix: <code>${e(f.command)}</code>`;
        if (f.altCommand) li += ` or <code>${e(f.altCommand)}</code>`;
        H.push(li + '</li>');
      }
      if (r.cmp.new.length > MAX_LISTED) H.push(`<li>... and ${r.cmp.new.length - MAX_LISTED} more.</li>`);
      H.push('</ul>');
    }
    H.push(`<h3>Fixed (${r.cmp.fixed.length})</h3>`);
    if (!r.cmp.fixed.length) H.push('<p>Nothing.</p>');
    else {
      H.push('<ul>');
      for (const f of r.cmp.fixed.slice(0, MAX_LISTED)) H.push(`<li><strong>${e(f.kind)}</strong> ${e(f.title)}${where(f) ? ` (<code>${e(where(f))}</code>)` : ''}</li>`);
      if (r.cmp.fixed.length > MAX_LISTED) H.push(`<li>... and ${r.cmp.fixed.length - MAX_LISTED} more.</li>`);
      H.push('</ul>');
    }
    const st = r.scan.stats ?? {};
    H.push(`<p>Unchanged: ${r.cmp.unchanged.length}. Checked: ${e(st.sourceFiles ?? '?')} source files, ${e(st.dependencies ?? '?')} dependencies, ${e(st.skippedFiles ?? '?')} skipped.</p>`);
    H.push(`<p class="muted">Scan notes: ${r.scan.notes.length ? r.scan.notes.map(e).join(' ') : 'none.'}</p></details>`);
  }
  H.push('<footer>This digest only shows what Reap found in the files it read; it does not prove that a repository is safe, and a repository with no findings may still have problems Reap cannot see.</footer>');
  H.push('</main></body></html>');
  return H.join('\n');
}
