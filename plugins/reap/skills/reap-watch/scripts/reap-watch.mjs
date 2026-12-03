#!/usr/bin/env node

// reap-watch/src/validate.mjs
import { existsSync, statSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
var PART = /^[A-Za-z0-9_.-]+$/;
function isGithubName(s) {
  if (typeof s !== "string" || s.includes("..")) return false;
  const parts = s.split("/");
  return parts.length === 2 && parts.every((p) => p.length > 0 && PART.test(p));
}
function isGitDir(p) {
  try {
    return statSync(p).isDirectory() && existsSync(resolve(p, ".git"));
  } catch {
    return false;
  }
}
function parseRepo(input) {
  if (typeof input !== "string" || input.trim() === "") {
    return { ok: false, error: "repository is empty" };
  }
  if (input.includes("\0") || input.includes("\n")) {
    return { ok: false, error: "repository contains control characters" };
  }
  if (isGithubName(input)) {
    return { ok: true, id: input, kind: "github", url: `https://github.com/${input}` };
  }
  if (!input.startsWith("-") && isGitDir(input)) {
    const abs = realpathSync(resolve(input));
    return { ok: true, id: abs, kind: "local", url: abs };
  }
  return {
    ok: false,
    error: `"${input.slice(0, 80)}" is not owner/name (letters, digits, _ . - only) and not a local git repository`
  };
}

// reap-watch/src/store.mjs
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  existsSync as existsSync2,
  openSync,
  closeSync,
  unlinkSync,
  statSync as statSync2
} from "node:fs";
import { resolve as resolve2, join } from "node:path";
import { createHash } from "node:crypto";
function dataDir() {
  return resolve2(process.env.REAP_WATCH_HOME || "./data");
}
function safeName(repoId) {
  const base = repoId.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^\.+/, "").slice(-60) || "repo";
  const h = createHash("sha1").update(repoId).digest("hex").slice(0, 8);
  return `${base}-${h}`;
}
function writeAtomic(file, text) {
  mkdirSync(resolve2(file, ".."), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}
var reposFile = () => join(dataDir(), "repos.json");
var DataError = class extends Error {
};
function loadRepos() {
  const f = reposFile();
  if (!existsSync2(f)) return [];
  let j;
  try {
    j = JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    throw new DataError(`${f} is not valid JSON: ${e.message}`);
  }
  if (!j || !Array.isArray(j.repos) || !j.repos.every((r) => typeof r === "string")) {
    throw new DataError(`${f} must look like {"repos": ["owner/name"]}`);
  }
  return j.repos;
}
function saveRepos(repos) {
  writeAtomic(reposFile(), JSON.stringify({ repos }, null, 2) + "\n");
}
var historyDir = (repoId) => join(dataDir(), "history", safeName(repoId));
var cacheDir = (repoId) => join(dataDir(), "cache", safeName(repoId));
var outDir = () => join(dataDir(), "out");
function listSnapshots(repoId) {
  const d = historyDir(repoId);
  if (!existsSync2(d)) return [];
  return readdirSync(d).filter((n) => n.endsWith(".json")).sort();
}
function readSnapshot(repoId, name) {
  try {
    const j = JSON.parse(readFileSync(join(historyDir(repoId), name), "utf8"));
    if (j && typeof j === "object" && j.scan && Array.isArray(j.scan.findings)) return j;
  } catch {
  }
  return null;
}
function latestSnapshot(repoId, skip = 0) {
  const out = [];
  for (const n of listSnapshots(repoId).reverse()) {
    const s = readSnapshot(repoId, n);
    if (s) out.push(s);
    if (out.length > skip) return out[skip];
  }
  return null;
}
function writeSnapshot(repoId, snapshot) {
  const stamp = snapshot.scannedAt.replace(/:/g, "-");
  writeAtomic(join(historyDir(repoId), `${stamp}.json`), JSON.stringify(snapshot, null, 2) + "\n");
}
function acquireLock() {
  const f = join(dataDir(), "run.lock");
  mkdirSync(dataDir(), { recursive: true });
  try {
    if (existsSync2(f) && Date.now() - statSync2(f).mtimeMs > 2 * 3600 * 1e3) unlinkSync(f);
    const fd = openSync(f, "wx");
    writeFileSync(fd, String(process.pid));
    closeSync(fd);
  } catch (e) {
    if (e.code === "EEXIST") return null;
    throw e;
  }
  return () => {
    try {
      unlinkSync(f);
    } catch {
    }
  };
}

// reap-watch/src/compare.mjs
var KINDS = ["unused-file", "vulnerable-dependency", "oversized-file", "old-comment"];
function findingId(f) {
  if (f && typeof f.id === "string" && f.id !== "") return f.id;
  return `${f?.kind}:${f?.path ?? f?.title}:${f?.line ?? ""}`;
}
function countByKind(findings) {
  const c = {};
  for (const k of KINDS) c[k] = 0;
  for (const f of findings) c[f.kind] = (c[f.kind] ?? 0) + 1;
  return c;
}
function compare(previous, current, opts = {}) {
  const cur = (current?.findings ?? []).map((f) => ({ ...f, id: findingId(f) }));
  const firstRun = previous == null;
  const prev = firstRun ? [] : (previous.findings ?? []).map((f) => ({ ...f, id: findingId(f) }));
  const prevIds = new Set(prev.map((f) => f.id));
  const curIds = new Set(cur.map((f) => f.id));
  const ignore = new Set(opts.ignoreFixedKinds ?? []);
  const added = cur.filter((f) => !prevIds.has(f.id));
  const fixed = prev.filter((f) => !curIds.has(f.id) && !ignore.has(f.kind));
  const unchanged = cur.filter((f) => prevIds.has(f.id));
  const now = countByKind(cur);
  const before = countByKind(prev);
  const countChange = {};
  for (const k of /* @__PURE__ */ new Set([...Object.keys(now), ...Object.keys(before)])) {
    countChange[k] = { before: before[k] ?? 0, now: now[k] ?? 0, delta: (now[k] ?? 0) - (before[k] ?? 0) };
  }
  return { firstRun, new: added, fixed, unchanged, countChange, counts: now, total: cur.length };
}

// reap-watch/src/run.mjs
import { join as join2 } from "node:path";

// reap-watch/src/scan.mjs
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { existsSync as existsSync3 } from "node:fs";
import { resolve as resolve3 } from "node:path";
var run = promisify(execFile);
var TIMEOUT_MS = 5 * 60 * 1e3;
var GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
async function git(args, cwd, timeout) {
  return run("git", args, { cwd, timeout, env: GIT_ENV, maxBuffer: 16 * 1024 * 1024 });
}
async function syncClone(repo, dir, deadline) {
  const left = () => Math.max(1e3, deadline - Date.now());
  if (existsSync3(resolve3(dir, ".git"))) {
    await git(["fetch", "--depth", "50", "origin", "HEAD"], dir, left());
    await git(["reset", "--hard", "FETCH_HEAD"], dir, left());
  } else {
    const url = repo.kind === "local" ? `file://${repo.url}` : repo.url;
    await git(["clone", "--depth", "50", "--", url, dir], void 0, left());
  }
}
var REAP = fileURLToPath(new URL("../vendor/reap.mjs", import.meta.url));
async function scan(dir, { offline, deadline }) {
  const fake = process.env.REAP_WATCH_SCANNER;
  const args = fake ? [fake, dir, "--json"] : [REAP, "scan", dir, "--json"];
  if (offline) args.push("--offline");
  let stdout;
  try {
    ({ stdout } = await run(process.execPath, args, {
      timeout: Math.max(1e3, deadline - Date.now()),
      maxBuffer: 64 * 1024 * 1024
    }));
  } catch (e) {
    if (e.killed) throw new Error("scan timed out");
    throw new Error(`scanner failed (exit ${e.code}): ${String(e.stderr || e.message).trim().slice(0, 300)}`);
  }
  let j;
  try {
    j = JSON.parse(stdout);
  } catch {
    throw new Error("scanner did not print valid JSON");
  }
  if (!j || typeof j !== "object" || !Array.isArray(j.findings)) {
    throw new Error("scanner JSON has no findings array");
  }
  return { repo: j.repo, stats: j.stats ?? {}, notes: Array.isArray(j.notes) ? j.notes : [], findings: j.findings };
}

// reap-watch/src/render.mjs
var MAX_LISTED = 20;
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"'`]/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
    "`": "&#96;"
  })[c]);
}
function escapeMd(s) {
  return String(s ?? "").replace(/\s+/g, " ").replace(/[\\`*_[\]<>|#]/g, (c) => `\\${c}`).trim();
}
function code(s) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return "`" + t.replace(/`/g, "'") + "`";
}
var where = (f) => f.path ? `${f.path}${f.line ? ":" + f.line : ""}` : "";
function newVulnCount(r) {
  return r.ok && r.cmp ? r.cmp.new.filter((f) => f.kind === "vulnerable-dependency").length : 0;
}
function countsLine(r) {
  return KINDS.map((k) => {
    const c = r.cmp.countChange[k];
    const d = r.cmp.firstRun || c.delta === 0 ? "" : ` (${c.delta > 0 ? "+" : ""}${c.delta})`;
    return `${k}: ${c.now}${d}`;
  }).join(", ");
}
function renderDigest(results, date) {
  const L = [];
  L.push(`# Reap Watch digest, ${date.slice(0, 10)}`, "");
  const failed = results.filter((r) => !r.ok).length;
  L.push(`${results.length} repositories watched, ${failed} failed.`, "");
  L.push("| Repository | Status | Findings | New | Fixed | New vulnerable deps |");
  L.push("| --- | --- | ---: | ---: | ---: | ---: |");
  for (const r of results) {
    if (!r.ok) {
      L.push(`| ${escapeMd(r.repo)} | FAILED | - | - | - | - |`);
    } else {
      const label = r.cmp.firstRun ? "first seen" : "compared";
      L.push(`| ${escapeMd(r.repo)} | ${label} | ${r.cmp.total} | ${r.cmp.new.length} | ${r.cmp.fixed.length} | ${newVulnCount(r)} |`);
    }
  }
  L.push("");
  for (const r of results) {
    L.push(`## ${escapeMd(r.repo)}`, "");
    if (!r.ok) {
      L.push(`**Failed:** ${escapeMd(r.error)}`);
      if (r.lastSuccess) L.push(`Last successful run: ${r.lastSuccess}.`);
      L.push("");
      continue;
    }
    L.push(`Scanned ${r.scannedAt}${r.offline ? " (offline)" : ""}. ${r.cmp.firstRun ? 'First run: no earlier snapshot, every finding is "first seen".' : "Compared with the previous snapshot."}`, "");
    L.push(`Counts: ${countsLine(r)}.`, "");
    if (r.vulnSkipped) {
      L.push("**Warning:** the vulnerability check was skipped in this run, so vulnerable dependencies were not checked and none are reported as fixed.", "");
    }
    L.push(`### ${r.cmp.firstRun ? "First seen" : "New"} (${r.cmp.new.length})`, "");
    if (!r.cmp.new.length) L.push("Nothing.");
    for (const f of r.cmp.new.slice(0, MAX_LISTED)) {
      let line = `- **${escapeMd(f.kind)}** ${escapeMd(f.title)}`;
      if (where(f)) line += ` (${code(where(f))})`;
      if (f.reason) line += `: ${escapeMd(f.reason)}`;
      if (f.command) line += ` Fix: ${code(f.command)}`;
      if (f.altCommand) line += ` or ${code(f.altCommand)}`;
      L.push(line);
    }
    if (r.cmp.new.length > MAX_LISTED) L.push(`- ... and ${r.cmp.new.length - MAX_LISTED} more (see the snapshot file).`);
    L.push("", `### Fixed (${r.cmp.fixed.length})`, "");
    if (!r.cmp.fixed.length) L.push("Nothing.");
    for (const f of r.cmp.fixed.slice(0, MAX_LISTED)) L.push(`- **${escapeMd(f.kind)}** ${escapeMd(f.title)}${where(f) ? ` (${code(where(f))})` : ""}`);
    if (r.cmp.fixed.length > MAX_LISTED) L.push(`- ... and ${r.cmp.fixed.length - MAX_LISTED} more.`);
    L.push("", `Unchanged: ${r.cmp.unchanged.length}.`, "");
    const st = r.scan.stats ?? {};
    L.push(`Checked: ${st.sourceFiles ?? "?"} source files, ${st.dependencies ?? "?"} dependencies, ${st.skippedFiles ?? "?"} skipped.`, "");
    L.push(`Scan notes: ${r.scan.notes.length ? r.scan.notes.map(escapeMd).join(" ") : "none."}`, "");
  }
  L.push("---", "", "This digest only shows what Reap found in the files it read; it does not prove that a repository is safe, and a repository with no findings may still have problems Reap cannot see.", "");
  return L.join("\n");
}
var CSS = `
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
function renderHtml(results, date) {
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
      H.push(`<tr><td>${e(r.repo)}</td><td>${r.cmp.firstRun ? "first seen" : "compared"}</td><td class="n">${r.cmp.total}</td><td class="n">${r.cmp.new.length}</td><td class="n">${r.cmp.fixed.length}</td><td class="n ${v ? "bad" : ""}">${v}</td></tr>`);
    }
  }
  H.push("</tbody></table></div>");
  for (const r of results) {
    H.push(`<details${!r.ok || newVulnCount(r) ? " open" : ""}><summary>${e(r.repo)}</summary>`);
    if (!r.ok) {
      H.push(`<p class="bad">Failed: ${e(r.error)}</p>`);
      if (r.lastSuccess) H.push(`<p class="muted">Last successful run: ${e(r.lastSuccess)}.</p>`);
      H.push("</details>");
      continue;
    }
    H.push(`<p>Scanned ${e(r.scannedAt)}${r.offline ? " (offline)" : ""}. ${r.cmp.firstRun ? 'First run: every finding is "first seen".' : "Compared with the previous snapshot."}</p>`);
    H.push(`<p>Counts: ${e(countsLine(r))}.</p>`);
    if (r.vulnSkipped) H.push('<p class="warn">The vulnerability check was skipped in this run, so vulnerable dependencies were not checked.</p>');
    H.push(`<h3>${r.cmp.firstRun ? "First seen" : "New"} (${r.cmp.new.length})</h3>`);
    if (!r.cmp.new.length) H.push("<p>Nothing.</p>");
    else {
      H.push("<ul>");
      for (const f of r.cmp.new.slice(0, MAX_LISTED)) {
        let li = `<li><strong>${e(f.kind)}</strong> ${e(f.title)}`;
        if (where(f)) li += ` (<code>${e(where(f))}</code>)`;
        if (f.reason) li += `: ${e(f.reason)}`;
        if (f.command) li += ` Fix: <code>${e(f.command)}</code>`;
        if (f.altCommand) li += ` or <code>${e(f.altCommand)}</code>`;
        H.push(li + "</li>");
      }
      if (r.cmp.new.length > MAX_LISTED) H.push(`<li>... and ${r.cmp.new.length - MAX_LISTED} more.</li>`);
      H.push("</ul>");
    }
    H.push(`<h3>Fixed (${r.cmp.fixed.length})</h3>`);
    if (!r.cmp.fixed.length) H.push("<p>Nothing.</p>");
    else {
      H.push("<ul>");
      for (const f of r.cmp.fixed.slice(0, MAX_LISTED)) H.push(`<li><strong>${e(f.kind)}</strong> ${e(f.title)}${where(f) ? ` (<code>${e(where(f))}</code>)` : ""}</li>`);
      if (r.cmp.fixed.length > MAX_LISTED) H.push(`<li>... and ${r.cmp.fixed.length - MAX_LISTED} more.</li>`);
      H.push("</ul>");
    }
    const st = r.scan.stats ?? {};
    H.push(`<p>Unchanged: ${r.cmp.unchanged.length}. Checked: ${e(st.sourceFiles ?? "?")} source files, ${e(st.dependencies ?? "?")} dependencies, ${e(st.skippedFiles ?? "?")} skipped.</p>`);
    H.push(`<p class="muted">Scan notes: ${r.scan.notes.length ? r.scan.notes.map(e).join(" ") : "none."}</p></details>`);
  }
  H.push("<footer>This digest only shows what Reap found in the files it read; it does not prove that a repository is safe, and a repository with no findings may still have problems Reap cannot see.</footer>");
  H.push("</main></body></html>");
  return H.join("\n");
}

// reap-watch/src/run.mjs
var VULN = "vulnerable-dependency";
function skippedVuln(scanResult, offline) {
  return offline || scanResult.notes.some((n) => /vulnerability check was skipped/i.test(String(n)));
}
async function scanOne(id, { offline }) {
  const repo = parseRepo(id);
  const prev = latestSnapshot(id);
  const lastSuccess = prev?.scannedAt;
  if (!repo.ok) return { repo: id, ok: false, error: repo.error, lastSuccess };
  const deadline = Date.now() + TIMEOUT_MS;
  try {
    await syncClone(repo, cacheDir(id), deadline);
    const result = await scan(cacheDir(id), { offline, deadline });
    const scannedAt = (/* @__PURE__ */ new Date()).toISOString();
    const vulnSkipped = skippedVuln(result, offline);
    const cmp = compare(prev?.scan ?? null, result, { ignoreFixedKinds: vulnSkipped ? [VULN] : [] });
    writeSnapshot(id, { repo: id, scannedAt, offline: !!offline, vulnSkipped, scan: result });
    return { repo: id, ok: true, scannedAt, scan: result, cmp, offline: !!offline, vulnSkipped, lastSuccess };
  } catch (e) {
    const msg = e.killed ? "timed out after 5 minutes" : String(e.message || e).split("\n")[0].slice(0, 300);
    return { repo: id, ok: false, error: msg, lastSuccess };
  }
}
async function runAll({ offline = false, only = null } = {}) {
  let repos = loadRepos();
  if (only) {
    const p = parseRepo(only);
    if (!p.ok) return { code: 2, message: p.error };
    if (!repos.includes(p.id)) return { code: 2, message: `${p.id} is not being watched` };
    repos = [p.id];
  }
  if (!repos.length) return { code: 2, message: "No repositories are watched. Use: add <repo>" };
  const release = acquireLock();
  if (!release) return { code: 2, message: "Another run is in progress (run.lock exists)." };
  try {
    const results = [];
    for (const id of repos) results.push(await scanOne(id, { offline }));
    const date = (/* @__PURE__ */ new Date()).toISOString();
    writeAtomic(join2(outDir(), "digest.md"), renderDigest(results, date));
    writeAtomic(join2(outDir(), "index.html"), renderHtml(results, date));
    const failed = results.filter((r) => !r.ok).length;
    const newVulns = results.reduce((n, r) => n + newVulnCount(r), 0);
    let code2 = 0;
    if (failed === results.length) code2 = 3;
    else if (newVulns > 0) code2 = 1;
    const message = `${results.length} repositories, ${failed} failed, ${newVulns} new vulnerable dependencies. Digest: ${join2(outDir(), "digest.md")}`;
    return { code: code2, message, results };
  } finally {
    release();
  }
}

// reap-watch/src/cli.mjs
var HELP = `Reap Watch: scan a list of repositories with Reap and report what is new and fixed.

Usage: reap-watch <command>
  add <repo>                          watch a repository (owner/name or a local git folder)
  remove <repo>                       stop watching it
  list                                show watched repositories and last successful run
  run [--offline] [--repo <repo>]     scan, compare, write data/out/digest.md and index.html
  diff <repo>                         compare the last two snapshots of a repository
  help

Data folder: $REAP_WATCH_HOME, or ./data
Exit codes of run: 0 nothing new and serious, 1 new vulnerable dependency,
2 bad usage or invalid data, 3 every repository failed.
`;
async function main(argv, out = console.log, err = console.error) {
  const [cmd, ...rest] = argv;
  try {
    switch (cmd) {
      case void 0:
      case "help":
      case "--help":
      case "-h":
        out(HELP);
        return cmd === void 0 ? 2 : 0;
      case "add": {
        if (rest.length !== 1) {
          err("Usage: add <repo>");
          return 2;
        }
        const p = parseRepo(rest[0]);
        if (!p.ok) {
          err(`Invalid repository: ${p.error}`);
          return 2;
        }
        const repos = loadRepos();
        if (repos.includes(p.id)) {
          out(`${p.id} is already watched. Nothing changed.`);
          return 0;
        }
        saveRepos([...repos, p.id]);
        out(`Added ${p.id}.`);
        return 0;
      }
      case "remove": {
        if (rest.length !== 1) {
          err("Usage: remove <repo>");
          return 2;
        }
        const p = parseRepo(rest[0]);
        const id = p.ok ? p.id : rest[0];
        const repos = loadRepos();
        if (!repos.includes(id)) {
          err(`${rest[0]} is not being watched.`);
          return 2;
        }
        saveRepos(repos.filter((r) => r !== id));
        out(`Removed ${id}.`);
        return 0;
      }
      case "list": {
        const repos = loadRepos();
        if (!repos.length) {
          out("No repositories are watched.");
          return 0;
        }
        for (const r of repos) out(`${r}  last successful run: ${latestSnapshot(r)?.scannedAt ?? "never"}`);
        return 0;
      }
      case "run": {
        let offline = false;
        let only = null;
        for (let i = 0; i < rest.length; i++) {
          if (rest[i] === "--offline") offline = true;
          else if (rest[i] === "--repo" && rest[i + 1] !== void 0) only = rest[++i];
          else {
            err(`Unknown or incomplete option: ${rest[i]}`);
            return 2;
          }
        }
        const r = await runAll({ offline, only });
        (r.code === 2 ? err : out)(r.message);
        if (r.results) {
          for (const x of r.results) if (!x.ok) err(`FAILED ${x.repo}: ${x.error}`);
        }
        return r.code;
      }
      case "diff": {
        if (rest.length !== 1) {
          err("Usage: diff <repo>");
          return 2;
        }
        const p = parseRepo(rest[0]);
        const id = p.ok ? p.id : rest[0];
        const cur = latestSnapshot(id);
        const prev = latestSnapshot(id, 1);
        if (!cur || !prev) {
          err(`${id} needs at least two snapshots. Run it twice first.`);
          return 2;
        }
        const c = compare(prev.scan, cur.scan);
        out(`${id}: ${prev.scannedAt} -> ${cur.scannedAt}`);
        for (const [k, v] of Object.entries(c.countChange)) out(`  ${k}: ${v.before} -> ${v.now}`);
        out(`New: ${c.new.length}`);
        for (const f of c.new) out(`  + [${f.kind}] ${f.title}`);
        out(`Fixed: ${c.fixed.length}`);
        for (const f of c.fixed) out(`  - [${f.kind}] ${f.title}`);
        out(`Unchanged: ${c.unchanged.length}`);
        return 0;
      }
      default:
        err(`Unknown command: ${String(cmd).slice(0, 40)}
`);
        err(HELP);
        return 2;
    }
  } catch (e) {
    if (e instanceof DataError) {
      err(e.message);
      return 2;
    }
    err(`Unexpected error: ${e.message}`);
    return 2;
  }
}

// reap-watch/bin/reap-watch.mjs
process.exitCode = await main(process.argv.slice(2));
