"""Reap Watch core: calls the bundled CLI and builds the digest. Standard library only.

Every subprocess gets an argument list (never a shell string) and a time limit.
The CLI keeps its own data (repos.json, history/<repo>/<time>.json) in
REAP_WATCH_HOME; this module only reads those files, and changes them by
calling the CLI.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path

APP_NAME = "reap-watch"
APP_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CLI = APP_ROOT / "engine" / "bin" / "reap-watch.mjs"

KINDS = ["unused-file", "vulnerable-dependency", "oversized-file", "old-comment"]
# The order an owner should work in: vulnerable dependencies, long files, old comments.
PRIORITY = ["vulnerable-dependency", "oversized-file", "old-comment", "unused-file"]

REPO_PART = re.compile(r"^[A-Za-z0-9_.-]+$")
MAX_REPO_LEN = 200

QUICK_TIMEOUT = 60  # add / remove: seconds
RUN_TIMEOUT = 1800  # a whole run: seconds (the CLI also limits each repository to 5 minutes)

HONEST_NOTES = [
    "Reap only reads files. It never runs, builds or installs anything from a repository.",
    "Unused files are found only in JavaScript and TypeScript. Other languages are checked "
    "for long files and old comments only.",
    "The vulnerable-dependency check needs the network (OSV.dev). If it was skipped, "
    "earlier vulnerabilities are not reported as fixed.",
    "Comment age depends on git history. Clones are shallow (50 commits), so older history is not seen.",
    "A scan with no findings does not mean a repository is clean. It means nothing was found "
    "in what was checked.",
]


# ---------------------------------------------------------------- paths


def data_dir() -> Path:
    """The app's own data folder; also REAP_WATCH_HOME for the CLI."""
    explicit = os.environ.get("REAP_WATCH_HOME")
    if explicit:
        return Path(explicit).expanduser().resolve()
    for name in ("KIROCREW_APP_DATA_DIR", "KIROCREW_APP_DATA"):
        if os.environ.get(name):
            return Path(os.environ[name]).expanduser().resolve()
    home = os.environ.get("KIROCREW_HOME")
    base = Path(home).expanduser() if home else Path.home() / ".kiro" / "crew"
    return (base / "apps" / APP_NAME / "data").resolve()


def agent_dir() -> Path:
    """Folder the triage agent reads. Not sealed read-only: the sandboxed weekly job must write here, and the agent has no write tool."""
    return data_dir() / "agent"


def cli_path() -> str:
    return os.environ.get("REAP_WATCH_CLI") or str(DEFAULT_CLI)


def node_path() -> str:
    explicit = os.environ.get("REAP_WATCH_NODE")
    if explicit:
        return explicit
    found = shutil.which("node")
    if found:
        return found
    for candidate in ("/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"):
        if os.path.exists(candidate):
            return candidate
    return "node"


# ---------------------------------------------------------------- validation


def valid_repo_name(value: object) -> bool:
    """Same rule as the CLI's isGithubName: owner/name, [A-Za-z0-9_.-], no '..'.

    The web API accepts nothing else: local paths are never accepted here.
    """
    if not isinstance(value, str) or len(value) > MAX_REPO_LEN or ".." in value:
        return False
    parts = value.split("/")
    return len(parts) == 2 and all(p and REPO_PART.fullmatch(p) for p in parts)


# ---------------------------------------------------------------- CLI calls


def cli_env() -> dict[str, str]:
    env = {
        "PATH": os.environ.get("PATH", "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin"),
        "HOME": os.environ.get("HOME", str(Path.home())),
        "LANG": os.environ.get("LANG", "C.UTF-8"),
        "REAP_WATCH_HOME": str(data_dir()),
        "GIT_TERMINAL_PROMPT": "0",
    }
    # Only for tests: use another scanner script.
    if os.environ.get("REAP_WATCH_SCANNER"):
        env["REAP_WATCH_SCANNER"] = os.environ["REAP_WATCH_SCANNER"]
    return env


def run_cli(args: list[str], timeout: int) -> dict:
    """Run the CLI with an argument list. Never raises for a non-zero exit."""
    data_dir().mkdir(parents=True, exist_ok=True)
    argv = [node_path(), cli_path(), *args]
    try:
        proc = subprocess.run(
            argv, capture_output=True, text=True, timeout=timeout,
            env=cli_env(), cwd=str(data_dir()), stdin=subprocess.DEVNULL, check=False,
        )
    except subprocess.TimeoutExpired:
        return {"code": 124, "stdout": "", "stderr": f"timed out after {timeout} seconds"}
    except OSError as exc:
        return {"code": 127, "stdout": "", "stderr": f"could not start the command line tool: {exc}"}
    return {"code": proc.returncode, "stdout": proc.stdout.strip(), "stderr": proc.stderr.strip()}


# ---------------------------------------------------------------- reading the CLI's data


def safe_name(repo_id: str) -> str:
    """Python twin of safeName() in engine/src/store.mjs (a test compares them)."""
    base = re.sub(r"[^A-Za-z0-9_.-]+", "_", repo_id)
    base = re.sub(r"^\.+", "", base)[-60:] or "repo"
    return f"{base}-{hashlib.sha1(repo_id.encode()).hexdigest()[:8]}"


def load_repos() -> list[str]:
    f = data_dir() / "repos.json"
    try:
        doc = json.loads(f.read_text("utf-8"))
        repos = doc["repos"]
        if isinstance(repos, list) and all(isinstance(r, str) for r in repos):
            return repos
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return []


def snapshots(repo_id: str) -> list[dict]:
    """Readable snapshots, newest first."""
    d = data_dir() / "history" / safe_name(repo_id)
    try:
        names = sorted((n for n in os.listdir(d) if n.endswith(".json")), reverse=True)
    except OSError:
        return []
    out = []
    for n in names:
        try:
            doc = json.loads((d / n).read_text("utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(doc, dict) and isinstance(doc.get("scan"), dict) and isinstance(
            doc["scan"].get("findings"), list
        ):
            out.append(doc)
        if len(out) >= 2:
            break
    return out


def finding_id(f: dict) -> str:
    fid = f.get("id")
    if isinstance(fid, str) and fid:
        return fid
    return f"{f.get('kind')}:{f.get('path') or f.get('title')}:{f.get('line', '')}"


def _clean(f: dict) -> dict:
    keep = ("kind", "title", "path", "line", "reason", "command", "commandNote")
    out = {k: f[k] for k in keep if k in f and isinstance(f[k], (str, int))}
    out["id"] = finding_id(f)
    return out


def _count(findings: list[dict]) -> dict:
    c = {k: 0 for k in KINDS}
    for f in findings:
        c[f.get("kind")] = c.get(f.get("kind"), 0) + 1
    return c


def repo_digest(repo_id: str) -> dict:
    snaps = snapshots(repo_id)
    if not snaps:
        return {"repo": repo_id, "scannedAt": None, "firstRun": None, "counts": {}, "total": 0,
                "new": [], "fixed": [], "notes": [], "offline": False, "vulnSkipped": False}
    cur = snaps[0]
    prev = snaps[1] if len(snaps) > 1 else None
    cur_f = [dict(f, id=finding_id(f)) for f in cur["scan"]["findings"] if isinstance(f, dict)]
    prev_f = [dict(f, id=finding_id(f)) for f in prev["scan"]["findings"] if isinstance(f, dict)] if prev else []
    cur_ids = {f["id"] for f in cur_f}
    prev_ids = {f["id"] for f in prev_f}
    vuln_skipped = bool(cur.get("vulnSkipped"))
    new = [f for f in cur_f if f["id"] not in prev_ids]
    fixed = [f for f in prev_f if f["id"] not in cur_ids
             and not (vuln_skipped and f.get("kind") == "vulnerable-dependency")]
    notes = [str(n) for n in cur["scan"].get("notes", []) if isinstance(n, str)]
    if vuln_skipped:
        notes.append("The vulnerability check did not run in this scan, so vulnerable dependencies "
                     "may be missing and none were reported as fixed.")
    stats = cur["scan"].get("stats") if isinstance(cur["scan"].get("stats"), dict) else {}
    return {
        "repo": repo_id,
        "scannedAt": cur.get("scannedAt"),
        "previousScannedAt": prev.get("scannedAt") if prev else None,
        "firstRun": prev is None,
        "offline": bool(cur.get("offline")),
        "vulnSkipped": vuln_skipped,
        "counts": _count(cur_f),
        "total": len(cur_f),
        "stats": {k: v for k, v in stats.items() if isinstance(v, (int, dict))},
        "new": [_clean(f) for f in new],
        "fixed": [_clean(f) for f in fixed],
        "notes": notes,
    }


def build_digest(failures: dict | None = None) -> dict:
    repos = []
    for r in load_repos():
        d = repo_digest(r)
        d["lastError"] = (failures or {}).get(r)
        repos.append(d)
    new_vulns = sum(1 for d in repos for f in d["new"] if f["kind"] == "vulnerable-dependency")
    notes = list(HONEST_NOTES)
    for d in repos:
        for n in d["notes"]:
            if n not in notes:
                notes.append(n)
    return {
        "generatedAt": now_iso(),
        "repos": repos,
        "totals": {
            "repos": len(repos),
            "new": sum(len(d["new"]) for d in repos),
            "fixed": sum(len(d["fixed"]) for d in repos),
            "newVulnerableDependencies": new_vulns,
            "neverScanned": sum(1 for d in repos if d["scannedAt"] is None),
        },
        "priority": PRIORITY,
        "notes": notes,
    }


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---------------------------------------------------------------- run state


class RunManager:
    """One run at a time. The last result is kept in data/run-state.json."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._running = False
        self._started_at: str | None = None
        self._thread: threading.Thread | None = None

    @staticmethod
    def _state_file() -> Path:
        return data_dir() / "run-state.json"

    def last_result(self) -> dict | None:
        try:
            doc = json.loads(self._state_file().read_text("utf-8"))
            return doc if isinstance(doc, dict) else None
        except (OSError, ValueError):
            return None

    def status(self) -> dict:
        with self._lock:
            return {"running": self._running, "startedAt": self._started_at, "last": self.last_result()}

    def start(self, offline: bool = False) -> bool:
        """Start a background run. False when one is already going."""
        with self._lock:
            if self._running:
                return False
            self._running = True
            self._started_at = now_iso()
        self._thread = threading.Thread(target=self._work, args=(offline,), daemon=True)
        self._thread.start()
        return True

    def wait(self, timeout: float = 30) -> None:
        if self._thread:
            self._thread.join(timeout)

    def _work(self, offline: bool) -> None:
        try:
            execute_run(offline=offline, started_at=self._started_at)
        finally:
            with self._lock:
                self._running = False


def execute_run(offline: bool = False, started_at: str | None = None) -> dict:
    """Run the CLI, then save the result and the digest the agent reads."""
    started = started_at or now_iso()
    args = ["run"] + (["--offline"] if offline else [])
    res = run_cli(args, RUN_TIMEOUT)
    failures = {}
    for line in res["stderr"].splitlines():
        m = re.match(r"^FAILED (.+?): (.*)$", line)
        if m:
            failures[m.group(1)] = m.group(2)[:300]
    summary = (res["stdout"].splitlines() or [""])[-1] or (res["stderr"].splitlines() or [""])[-1]
    result = {
        "exitCode": res["code"],
        "startedAt": started,
        "finishedAt": now_iso(),
        "summary": summary[:500],
        "offline": offline,
        "failures": failures,
        "meaning": {
            0: "Nothing new and serious.",
            1: "At least one new vulnerable dependency.",
            2: "Bad usage or invalid data (or nothing watched, or another run in progress).",
            3: "Every repository failed.",
            124: "The run timed out.",
            127: "The command line tool could not start.",
        }.get(res["code"], "Unexpected exit code."),
    }
    write_json(RunManager._state_file(), result)
    write_json(agent_dir() / "digest.json", dict(build_digest(failures), lastRun=result))
    return result


def write_json(path: Path, doc: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(doc, indent=2) + "\n", "utf-8")
    os.replace(tmp, path)


def last_failures() -> dict:
    last = RunManager().last_result()
    return last.get("failures", {}) if last else {}
