"""Reap Watch backend for Kiro Crew. Python 3 standard library only.

The gateway starts this file, sets PORT, and reverse-proxies /apps/reap-watch/api/*
to it, signing each request (X-KiroCrew-Proxy). The server binds to 127.0.0.1 only
and answers JSON only. Paths are accepted with or without the proxy prefix:
/api/repos, /repos and /apps/reap-watch/api/repos are the same route.

  GET    /health
  GET    /api/repos               watched repositories, last successful run, counts
  POST   /api/repos               {"repo": "owner/name"}
  DELETE /api/repos/<owner>/<name>
  POST   /api/run                 start a run in the background (409 when one is going)
  GET    /api/run                 {"running": bool, "last": {...}}
  GET    /api/digest              new and fixed findings from the saved snapshots
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import core  # noqa: E402

PORT = int(os.environ.get("PORT", 9100))
APP_NAME = os.environ.get("KIROCREW_APP_NAME", "reap-watch")
MAX_BODY = 4096
MAX_SKEW = 60
RUNS = core.RunManager()


def proxy_signature_ok(header: str, method: str, target: str, body: bytes) -> bool:
    """Check X-KiroCrew-Proxy: '<ts>:<hmac_sha256(secret, ts:method:target:sha256(body))>'.

    Fails closed: with no KIROCREW_PROXY_SECRET only REAP_WATCH_ALLOW_UNSIGNED=1 (tests,
    running the file by hand) lets requests through.
    """
    secret = os.environ.get("KIROCREW_PROXY_SECRET", "")
    if not secret:
        return os.environ.get("REAP_WATCH_ALLOW_UNSIGNED") == "1"
    ts, _, sig = (header or "").partition(":")
    if not (ts.isascii() and ts.isdigit()) or len(ts) > 12 or not sig:
        return False
    if abs(time.time() - int(ts)) > MAX_SKEW:
        return False
    msg = f"{ts}:{method}:{target}:{hashlib.sha256(body).hexdigest()}"
    want = hmac.new(secret.encode(), msg.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(want.encode(), sig.encode("utf-8", "surrogatepass"))


def route_of(raw_path: str) -> str:
    """Strip the query string, the proxy prefix and /api, so routes are '/repos' etc."""
    path = urlsplit(raw_path).path
    for prefix in (f"/apps/{APP_NAME}", f"/api/apps/{APP_NAME}"):
        if path == prefix or path.startswith(prefix + "/"):
            path = path[len(prefix):] or "/"
    if path == "/api" or path.startswith("/api/"):
        path = path[4:] or "/"
    return path.rstrip("/") or "/"


def repos_overview() -> list[dict]:
    last = core.RunManager().last_result() or {}
    failures = last.get("failures", {}) if isinstance(last.get("failures"), dict) else {}
    out = []
    for repo in core.load_repos():
        d = core.repo_digest(repo)
        err = failures.get(repo)
        status = "failed" if err else ("never run" if d["scannedAt"] is None else "ok")
        out.append({
            "repo": repo,
            "status": status,
            "lastRun": d["scannedAt"],
            "lastError": err,
            "counts": d["counts"],
            "total": d["total"],
            "newCount": len(d["new"]),
            "fixedCount": len(d["fixed"]),
            "firstRun": d["firstRun"],
        })
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "ReapWatch"
    sys_version = ""

    def log_message(self, *args):  # no request logging: paths can carry names
        pass

    # --- plumbing
    def _json(self, code: int, doc: dict | list) -> None:
        data = json.dumps(doc).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self) -> bytes | None:
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        if n < 0 or n > MAX_BODY:
            return None
        return self.rfile.read(n) if n else b""

    def _handle(self, method: str) -> None:
        body = self._read_body()
        route = route_of(self.path)
        if body is None:
            return self._json(413, {"error": "request body too large or invalid"})
        if route != "/health" and not proxy_signature_ok(
            self.headers.get("X-KiroCrew-Proxy", ""), method, self.path, body
        ):
            return self._json(401, {"error": "unauthorized"})
        try:
            self._dispatch(method, route, body)
        except Exception:  # noqa: BLE001 - never leak internals
            self._json(500, {"error": "internal error"})

    def do_GET(self):  # noqa: N802
        self._handle("GET")

    def do_POST(self):  # noqa: N802
        self._handle("POST")

    def do_DELETE(self):  # noqa: N802
        self._handle("DELETE")

    def do_PUT(self):  # noqa: N802
        self._handle("PUT")

    def do_PATCH(self):  # noqa: N802
        self._handle("PATCH")

    # --- routes
    def _dispatch(self, method: str, route: str, body: bytes) -> None:
        if route == "/health" and method == "GET":
            return self._json(200, {"status": "ok", "app": APP_NAME})
        if route == "/repos":
            if method == "GET":
                return self._json(200, {"repos": repos_overview()})
            if method == "POST":
                return self._add_repo(body)
        if route.startswith("/repos/") and method == "DELETE":
            return self._remove_repo(unquote(route[len("/repos/"):]))
        if route == "/run":
            if method == "GET":
                return self._json(200, RUNS.status())
            if method == "POST":
                return self._start_run(body)
        if route == "/digest" and method == "GET":
            last = core.RunManager().last_result()
            failures = last.get("failures", {}) if last else {}
            digest = core.build_digest(failures if isinstance(failures, dict) else {})
            digest["lastRun"] = last
            return self._json(200, digest)
        known = {"/health", "/repos", "/run", "/digest"}
        if route in known or route.startswith("/repos/"):
            return self._json(405, {"error": "method not allowed"})
        self._json(404, {"error": "not found"})

    def _json_body(self, body: bytes) -> dict | None:
        try:
            doc = json.loads(body.decode("utf-8")) if body else {}
        except (ValueError, UnicodeDecodeError):
            return None
        return doc if isinstance(doc, dict) else None

    def _add_repo(self, body: bytes) -> None:
        doc = self._json_body(body)
        repo = doc.get("repo") if doc else None
        if not core.valid_repo_name(repo):
            return self._json(400, {"error": "repo must be owner/name: letters, digits, _ . - only, no '..'. "
                                             "Local paths are not accepted here."})
        res = core.run_cli(["add", repo], core.QUICK_TIMEOUT)
        if res["code"] != 0:
            return self._json(400 if res["code"] == 2 else 500, {"error": (res["stderr"] or "add failed")[:300]})
        self._json(200, {"repo": repo, "message": res["stdout"]})

    def _remove_repo(self, repo: str) -> None:
        if not core.valid_repo_name(repo):
            return self._json(400, {"error": "repo must be owner/name"})
        if repo not in core.load_repos():
            return self._json(404, {"error": f"{repo} is not being watched"})
        res = core.run_cli(["remove", repo], core.QUICK_TIMEOUT)
        if res["code"] != 0:
            return self._json(500, {"error": (res["stderr"] or "remove failed")[:300]})
        self._json(200, {"repo": repo, "message": res["stdout"]})

    def _start_run(self, body: bytes) -> None:
        doc = self._json_body(body)
        if doc is None or not isinstance(doc.get("offline", False), bool):
            return self._json(400, {"error": 'body must be JSON like {} or {"offline": true}'})
        if not core.load_repos():
            return self._json(400, {"error": "No repositories are watched. Add one first."})
        if not RUNS.start(offline=bool(doc.get("offline"))):
            return self._json(409, {"error": "a run is already going", **RUNS.status()})
        self._json(202, {"started": True, **RUNS.status()})


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows SO_REUSEADDR lets a second copy bind a live port; Kiro Crew detects
    # a port collision by the child failing to bind, so it must be allowed to fail.
    allow_reuse_address = not sys.platform.startswith("win")


def make_server(port: int) -> Server:
    return Server(("127.0.0.1", port), Handler)


if __name__ == "__main__":
    print(f"{APP_NAME} backend on 127.0.0.1:{PORT}", flush=True)
    make_server(PORT).serve_forever()
