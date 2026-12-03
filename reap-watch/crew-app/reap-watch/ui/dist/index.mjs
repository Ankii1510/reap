import { jsxs as a, jsx as r, Fragment as R } from "react/jsx-runtime";
import { useAppApi as B } from "@kirocrew/app-sdk";
import { useState as c, useRef as H, useCallback as z, useEffect as L } from "react";
const J = `
.rw-page { background:#15101d; color:#f4ece1; padding:20px 24px 40px; overflow-y:auto; flex:1; min-height:0; font-size:15px; line-height:1.5; }
.rw-page * { box-sizing:border-box; }
.rw-header { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; }
.rw-h1 { margin:0; font-size:28px; color:#ff9a3c; }
.rw-h2 { margin:24px 0 8px; font-size:20px; color:#c4a3ff; }
.rw-h3 { margin:0 0 4px; font-size:17px; color:#f4ece1; }
.rw-h4 { margin:14px 0 6px; font-size:15px; color:#ff9a3c; }
.rw-muted { color:#c9bdd6; margin:2px 0; }
.rw-small { font-size:13px; }
.rw-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
.rw-honest { background:#241a33; color:#f4ece1; border-left:4px solid #ff9a3c; padding:10px 14px; margin:14px 0; border-radius:6px; }
.rw-ok { color:#8be99a; margin:6px 0; }
.rw-warn { color:#ffcf6b; margin:6px 0; }
.rw-bad { color:#ff8a8a; margin:6px 0; }
.rw-live { min-height:28px; }
.rw-progress { display:flex; align-items:center; gap:10px; flex-wrap:wrap; color:#f4ece1; }
.rw-progress progress { width:180px; accent-color:#ff9a3c; }
.rw-section { margin-top:8px; }
.rw-scroll { overflow-x:auto; }
.rw-table { width:100%; border-collapse:collapse; background:#1d1727; color:#f4ece1; }
.rw-table th, .rw-table td { text-align:left; padding:8px 10px; border-bottom:1px solid #3a2d4d; vertical-align:top; }
.rw-table thead th { color:#c4a3ff; font-weight:600; }
.rw-table tbody th { font-weight:600; }
.rw-actions { white-space:nowrap; }
.rw-actions .rw-btn + .rw-btn { margin-left:6px; }
.rw-status { display:inline-block; padding:1px 8px; border-radius:10px; border:1px solid currentColor; font-size:13px; }
.rw-status-ok { color:#8be99a; }
.rw-status-failed { color:#ff8a8a; }
.rw-status-never-run { color:#c9bdd6; }
.rw-chip { display:inline-block; margin:2px 0 0 6px; padding:0 7px; border-radius:10px; background:#2d2140; color:#f4ece1; font-size:12px; }
.rw-btn { background:#2d2140; color:#f4ece1; border:1px solid #6b5594; border-radius:6px; padding:6px 12px; font:inherit; cursor:pointer; }
.rw-btn:hover:not(:disabled) { background:#3b2b54; }
.rw-btn:disabled { opacity:.55; cursor:not-allowed; }
.rw-primary { background:#ff9a3c; color:#1a1005; border-color:#ff9a3c; font-weight:600; }
.rw-primary:hover:not(:disabled) { background:#ffae60; }
.rw-danger { background:#5a1d1d; color:#ffe2e2; border-color:#ff8a8a; }
.rw-btn:focus-visible, .rw-input:focus-visible, summary:focus-visible { outline:3px solid #c4a3ff; outline-offset:2px; }
.rw-form { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-top:14px; }
.rw-form p { flex-basis:100%; margin:0; }
.rw-input { background:#0e0a14; color:#f4ece1; border:1px solid #6b5594; border-radius:6px; padding:6px 10px; font:inherit; min-width:240px; }
.rw-card { background:#1d1727; color:#f4ece1; border:1px solid #3a2d4d; border-radius:8px; padding:12px 16px; margin:12px 0; }
.rw-list { list-style:none; margin:0; padding:0; }
.rw-finding { padding:8px 0; border-top:1px solid #3a2d4d; }
.rw-finding:first-child { border-top:0; }
.rw-reason { margin:2px 0; }
.rw-cmd { margin:2px 0; }
.rw-cmd code, .rw-page code { background:#0e0a14; color:#8be99a; padding:1px 6px; border-radius:4px; font-family:ui-monospace,Menlo,Consolas,monospace; word-break:break-all; }
.rw-count { display:inline-block; min-width:22px; text-align:center; background:#2d2140; color:#f4ece1; border-radius:10px; font-size:13px; padding:0 6px; }
.rw-kind { display:inline-block; padding:0 8px; border-radius:10px; font-size:12px; border:1px solid currentColor; }
.rw-kind-vulnerable-dependency { color:#ff8a8a; }
.rw-kind-oversized-file { color:#ffcf6b; }
.rw-kind-old-comment { color:#c4a3ff; }
.rw-kind-unused-file { color:#c9bdd6; }
.rw-page summary { cursor:pointer; color:#c4a3ff; }
.rw-page label { color:#f4ece1; font-weight:600; }
@media (prefers-reduced-motion: reduce) { .rw-progress progress { animation:none; } }
`, I = {
  "vulnerable-dependency": "Vulnerable dependency",
  "oversized-file": "Long file",
  "old-comment": "Old comment",
  "unused-file": "Unused file"
}, E = ["vulnerable-dependency", "oversized-file", "old-comment", "unused-file"];
function F(e) {
  const i = (s) => {
    const t = E.indexOf(s);
    return t === -1 ? E.length : t;
  };
  return [...e].sort((s, t) => i(s.kind) - i(t.kind));
}
function x(e) {
  if (!e) return "never";
  const i = new Date(e);
  return Number.isNaN(i.getTime()) ? "unknown" : i.toLocaleString();
}
function K(e, i) {
  const s = new Date(e).getTime();
  if (Number.isNaN(s)) return "";
  const t = Math.max(0, Math.round((i - s) / 1e3));
  return `${Math.floor(t / 60)}m ${String(t % 60).padStart(2, "0")}s.`;
}
function b(e) {
  const i = e == null ? void 0 : e.body;
  if (typeof i == "string")
    try {
      const t = JSON.parse(i), d = t == null ? void 0 : t.error;
      if (typeof d == "string" && d) return d;
    } catch {
    }
  const s = e == null ? void 0 : e.status;
  return typeof s == "number" ? `The request failed (HTTP ${s}).` : e instanceof Error ? e.message : "The request failed.";
}
const f = "/apps/reap-watch/api";
function U({ f: e }) {
  return /* @__PURE__ */ a("li", { className: "rw-finding", children: [
    /* @__PURE__ */ a("div", { children: [
      /* @__PURE__ */ r("span", { className: `rw-kind rw-kind-${e.kind}`, children: I[e.kind] ?? e.kind }),
      " ",
      /* @__PURE__ */ r("strong", { children: e.title || e.path || e.id }),
      e.path && e.path !== e.title ? /* @__PURE__ */ a("span", { className: "rw-muted", children: [
        " ",
        e.path
      ] }) : null
    ] }),
    e.reason ? /* @__PURE__ */ r("div", { className: "rw-reason", children: e.reason }) : null,
    e.command ? /* @__PURE__ */ a("div", { className: "rw-cmd", children: [
      /* @__PURE__ */ r("span", { className: "rw-muted", children: "Command to fix (shown only, never run here): " }),
      /* @__PURE__ */ r("code", { children: e.command }),
      e.commandNote ? /* @__PURE__ */ r("div", { className: "rw-muted", children: e.commandNote }) : null
    ] }) : /* @__PURE__ */ r("div", { className: "rw-muted", children: "No fix command for this finding." })
  ] });
}
function T({ title: e, items: i, empty: s }) {
  const t = F(i);
  return /* @__PURE__ */ a("section", { "aria-label": e, children: [
    /* @__PURE__ */ a("h4", { className: "rw-h4", children: [
      e,
      " ",
      /* @__PURE__ */ r("span", { className: "rw-count", children: i.length })
    ] }),
    t.length === 0 ? /* @__PURE__ */ r("p", { className: "rw-muted", children: s }) : /* @__PURE__ */ r("ul", { className: "rw-list", children: t.map((d) => /* @__PURE__ */ r(U, { f: d }, d.id)) })
  ] });
}
function _({ d: e }) {
  return /* @__PURE__ */ a("article", { className: "rw-card", "aria-label": `Digest for ${e.repo}`, children: [
    /* @__PURE__ */ r("h3", { className: "rw-h3", children: e.repo }),
    e.scannedAt === null ? /* @__PURE__ */ r("p", { className: "rw-muted", children: "Not scanned yet. Press “Run now”." }) : /* @__PURE__ */ a(R, { children: [
      /* @__PURE__ */ a("p", { className: "rw-muted", children: [
        "Scanned ",
        x(e.scannedAt),
        e.previousScannedAt ? `, compared with ${x(e.previousScannedAt)}` : "",
        "."
      ] }),
      e.firstRun ? /* @__PURE__ */ r("p", { className: "rw-warn", children: "First scan of this repository: everything found is listed as new. Nothing was compared yet." }) : null,
      e.vulnSkipped || e.offline ? /* @__PURE__ */ r("p", { className: "rw-warn", children: "The vulnerability check did not run in this scan. Dependencies were not checked, and nothing was reported as fixed for them." }) : null,
      /* @__PURE__ */ r(T, { title: "New", items: e.new, empty: "Nothing new was found in what Reap checked." }),
      /* @__PURE__ */ r(T, { title: "Fixed", items: e.fixed, empty: "Nothing was fixed since the previous scan." }),
      e.notes.length ? /* @__PURE__ */ a("details", { children: [
        /* @__PURE__ */ a("summary", { children: [
          "Scan notes (",
          e.notes.length,
          ")"
        ] }),
        /* @__PURE__ */ r("ul", { children: e.notes.map((i, s) => /* @__PURE__ */ r("li", { children: i }, s)) })
      ] }) : null
    ] }),
    e.lastError ? /* @__PURE__ */ a("p", { className: "rw-bad", children: [
      "Last run failed for this repository: ",
      e.lastError
    ] }) : null
  ] });
}
function Y() {
  const e = B(), [i, s] = c(null), [t, d] = c(null), [l, C] = c({ running: !1, startedAt: null, last: null }), [A, p] = c(null), [S, h] = c(null), [y, $] = c(""), [W, D] = c(!1), [O, N] = c(null), [j, M] = c(() => Date.now()), v = H(!1), m = z(async () => {
    try {
      const [n, o] = await Promise.all([
        e.get(`${f}/repos`),
        e.get(`${f}/digest`)
      ]);
      s(n.repos), d(o);
    } catch (n) {
      p(b(n));
    }
  }, [e]), g = z(async () => {
    try {
      const n = await e.get(`${f}/run`);
      return C(n), n;
    } catch (n) {
      return p(b(n)), null;
    }
  }, [e]);
  L(() => {
    m(), g();
  }, [m, g]), L(() => {
    if (!l.running) {
      v.current && (v.current = !1, m());
      return;
    }
    v.current = !0;
    const n = window.setInterval(() => void g(), 2e3), o = window.setInterval(() => M(Date.now()), 1e3);
    return () => {
      window.clearInterval(n), window.clearInterval(o);
    };
  }, [l.running, g, m]);
  async function P(n) {
    n.preventDefault();
    const o = y.trim();
    if (o) {
      D(!0), p(null), h(null);
      try {
        await e.post(`${f}/repos`, { repo: o }), $(""), h(`Added ${o}. Press “Run now” to scan it.`), await m();
      } catch (k) {
        p(b(k));
      } finally {
        D(!1);
      }
    }
  }
  async function q(n) {
    N(null), p(null), h(null);
    try {
      await e.del(`${f}/repos/${n}`), h(`Removed ${n}. Its saved scans stay on disk.`), await m();
    } catch (o) {
      p(b(o));
    }
  }
  async function V() {
    p(null), h(null);
    try {
      const n = await e.post(`${f}/run`, {});
      C({ ...n, running: !0 });
    } catch (n) {
      (n == null ? void 0 : n.status) === 409 ? (h("A run is already going. Showing its progress."), await g()) : p(b(n));
    }
  }
  const u = t == null ? void 0 : t.totals, w = l.last;
  return /* @__PURE__ */ a("div", { className: "rw-page", children: [
    /* @__PURE__ */ r("style", { children: J }),
    /* @__PURE__ */ a("header", { className: "rw-header", children: [
      /* @__PURE__ */ a("div", { children: [
        /* @__PURE__ */ r("h1", { className: "rw-h1", children: "Reap Watch" }),
        /* @__PURE__ */ r("p", { className: "rw-muted", children: "Weekly scan of your repositories: what is new, what got fixed." })
      ] }),
      /* @__PURE__ */ r("button", { type: "button", className: "rw-btn rw-primary", onClick: V, disabled: l.running || !i || i.length === 0, children: l.running ? "Running…" : "Run now" })
    ] }),
    /* @__PURE__ */ r("p", { className: "rw-honest", role: "note", children: "Reap only reads files; it never runs anything from a repository. Unused files are found only in JavaScript and TypeScript. The vulnerability check needs the network. A scan with nothing found does not mean a repository is clean." }),
    /* @__PURE__ */ a("div", { "aria-live": "polite", className: "rw-live", children: [
      A ? /* @__PURE__ */ r("p", { className: "rw-bad", role: "alert", children: A }) : null,
      S ? /* @__PURE__ */ r("p", { className: "rw-ok", children: S }) : null,
      l.running ? /* @__PURE__ */ a("div", { className: "rw-progress", children: [
        /* @__PURE__ */ r("progress", { "aria-label": "Scan in progress" }),
        /* @__PURE__ */ a("span", { children: [
          " Scanning… ",
          l.startedAt ? K(l.startedAt, j) : "",
          " Cloning, scanning and checking dependencies can take a few minutes per repository."
        ] })
      ] }) : w ? /* @__PURE__ */ a("p", { className: w.exitCode === 0 ? "rw-ok" : w.exitCode === 1 ? "rw-warn" : "rw-bad", children: [
        "Last run ",
        x(w.finishedAt),
        ": exit code ",
        w.exitCode,
        " (",
        w.meaning,
        ") ",
        w.summary
      ] }) : /* @__PURE__ */ r("p", { className: "rw-muted", children: "No run yet." })
    ] }),
    /* @__PURE__ */ a("section", { "aria-label": "Watched repositories", className: "rw-section", children: [
      /* @__PURE__ */ r("h2", { className: "rw-h2", children: "Watched repositories" }),
      i === null ? /* @__PURE__ */ r("p", { className: "rw-muted", children: "Loading…" }) : i.length === 0 ? /* @__PURE__ */ r("p", { className: "rw-muted", children: "No repositories yet. Add one below, for example psf/requests." }) : /* @__PURE__ */ r("div", { className: "rw-scroll", children: /* @__PURE__ */ a("table", { className: "rw-table", children: [
        /* @__PURE__ */ r("thead", { children: /* @__PURE__ */ a("tr", { children: [
          /* @__PURE__ */ r("th", { scope: "col", children: "Repository" }),
          /* @__PURE__ */ r("th", { scope: "col", children: "Status" }),
          /* @__PURE__ */ r("th", { scope: "col", children: "Last successful run" }),
          /* @__PURE__ */ r("th", { scope: "col", children: "Findings" }),
          /* @__PURE__ */ r("th", { scope: "col", children: "New" }),
          /* @__PURE__ */ r("th", { scope: "col", children: /* @__PURE__ */ r("span", { className: "rw-sr", children: "Actions" }) })
        ] }) }),
        /* @__PURE__ */ r("tbody", { children: i.map((n) => /* @__PURE__ */ a("tr", { children: [
          /* @__PURE__ */ r("th", { scope: "row", children: n.repo }),
          /* @__PURE__ */ a("td", { children: [
            /* @__PURE__ */ r("span", { className: `rw-status rw-status-${n.status.replace(" ", "-")}`, children: n.status }),
            n.lastError ? /* @__PURE__ */ r("div", { className: "rw-bad rw-small", children: n.lastError }) : null
          ] }),
          /* @__PURE__ */ r("td", { children: x(n.lastRun) }),
          /* @__PURE__ */ r("td", { children: n.lastRun === null ? "–" : /* @__PURE__ */ a("span", { title: "Counts per kind", children: [
            n.total,
            " total",
            F(Object.entries(n.counts).filter(([, o]) => o > 0).map(([o, k]) => ({ kind: o, n: k, id: o }))).map((o) => /* @__PURE__ */ a("span", { className: "rw-chip", children: [
              o.n,
              " ",
              I[o.kind] ?? o.kind
            ] }, o.kind))
          ] }) }),
          /* @__PURE__ */ r("td", { children: n.lastRun === null ? "–" : n.firstRun ? `${n.newCount} (first scan)` : n.newCount }),
          /* @__PURE__ */ r("td", { className: "rw-actions", children: O === n.repo ? /* @__PURE__ */ a(R, { children: [
            /* @__PURE__ */ a("button", { type: "button", className: "rw-btn rw-danger", onClick: () => void q(n.repo), disabled: l.running, children: [
              "Confirm remove ",
              n.repo
            ] }),
            /* @__PURE__ */ r("button", { type: "button", className: "rw-btn", onClick: () => N(null), children: "Cancel" })
          ] }) : /* @__PURE__ */ r("button", { type: "button", className: "rw-btn", onClick: () => N(n.repo), disabled: l.running, "aria-label": `Remove ${n.repo}`, children: "Remove" }) })
        ] }, n.repo)) })
      ] }) }),
      /* @__PURE__ */ a("form", { className: "rw-form", onSubmit: P, children: [
        /* @__PURE__ */ r("label", { htmlFor: "rw-repo", children: "Add repository" }),
        /* @__PURE__ */ r(
          "input",
          {
            id: "rw-repo",
            className: "rw-input",
            value: y,
            onChange: (n) => $(n.target.value),
            placeholder: "owner/name",
            maxLength: 200,
            autoComplete: "off",
            spellCheck: !1,
            "aria-describedby": "rw-repo-help"
          }
        ),
        /* @__PURE__ */ r("button", { type: "submit", className: "rw-btn rw-primary", disabled: W || l.running || y.trim() === "", children: "Add repository" }),
        /* @__PURE__ */ r("p", { id: "rw-repo-help", className: "rw-muted rw-small", children: "A GitHub repository as owner/name (letters, digits, _ . - only). Local folders are not accepted here." })
      ] })
    ] }),
    /* @__PURE__ */ a("section", { "aria-label": "Digest", className: "rw-section", children: [
      /* @__PURE__ */ r("h2", { className: "rw-h2", children: "Digest" }),
      t === null ? /* @__PURE__ */ r("p", { className: "rw-muted", children: "Loading…" }) : /* @__PURE__ */ a(R, { children: [
        u ? /* @__PURE__ */ a("p", { className: "rw-muted", children: [
          u.new,
          " new, ",
          u.fixed,
          " fixed, ",
          u.newVulnerableDependencies,
          " new vulnerable",
          " ",
          u.newVulnerableDependencies === 1 ? "dependency" : "dependencies",
          " across ",
          u.repos,
          " ",
          u.repos === 1 ? "repository" : "repositories",
          "."
        ] }) : null,
        t.repos.length === 0 ? /* @__PURE__ */ r("p", { className: "rw-muted", children: "Nothing to show yet." }) : t.repos.map((n) => /* @__PURE__ */ r(_, { d: n }, n.repo)),
        /* @__PURE__ */ a("details", { className: "rw-card", open: !0, children: [
          /* @__PURE__ */ r("summary", { children: "What was not checked" }),
          /* @__PURE__ */ r("ul", { children: t.notes.map((n, o) => /* @__PURE__ */ r("li", { children: n }, o)) })
        ] })
      ] })
    ] })
  ] });
}
export {
  Y as default
};
