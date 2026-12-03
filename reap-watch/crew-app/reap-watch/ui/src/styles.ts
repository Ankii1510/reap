// Dark Halloween palette. All colours are set here, as a pair of background and text each time.
// Contrast against the page background (#15101d): text #f4ece1 about 15:1, muted #c9bdd6 about 10:1,
// orange #ff9a3c about 9:1, green #8be99a about 12:1, red #ff8a8a about 8:1, purple #c4a3ff about 8:1.
export const CSS = `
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
`
