"""Smoke test with the REAL engine and the network (not part of the unit tests).

Starts backend/server.py on a free loopback port with its own data folder, signs requests the way the
gateway does, adds a repository, runs twice and prints the answers (shortened).

    python3 scripts/smoke.py [owner/name] [data-folder]
"""
import hashlib
import hmac
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
SECRET = "smoke-test-secret"
REPO = sys.argv[1] if len(sys.argv) > 1 else "psf/requests"
HOME = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(tempfile.mkdtemp(prefix="reap-watch-smoke-"))


def call(port, method, path, body=None):
    raw = json.dumps(body).encode() if body is not None else b""
    ts = str(int(time.time()))
    msg = f"{ts}:{method}:{path}:{hashlib.sha256(raw).hexdigest()}"
    sig = hmac.new(SECRET.encode(), msg.encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=raw or None, method=method,
                                 headers={"X-KiroCrew-Proxy": f"{ts}:{sig}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def show(title, code, doc, limit=900):
    text = json.dumps(doc, indent=1)
    print(f"--- {title} -> HTTP {code}\n{text[:limit]}{' ...' if len(text) > limit else ''}")


def run_and_wait(port):
    show("POST /api/run", *call(port, "POST", "/api/run", {}))
    code, doc = call(port, "POST", "/api/run", {})
    show("POST /api/run (second, while running)", code, {k: doc.get(k) for k in ("error", "running")})
    for _ in range(600):
        code, doc = call(port, "GET", "/api/run")
        if not doc["running"]:
            show("GET /api/run (finished)", code, doc)
            return
        time.sleep(1)
    raise SystemExit("run did not finish in 10 minutes")


def main():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    env = dict(os.environ, PORT=str(port), KIROCREW_PROXY_SECRET=SECRET, REAP_WATCH_HOME=str(HOME))
    env.pop("REAP_WATCH_ALLOW_UNSIGNED", None)
    HOME.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen([sys.executable, str(APP / "backend" / "server.py")], env=env)
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=1).read()
                break
            except OSError:
                time.sleep(0.1)
        print(f"data folder: {HOME}\nunsigned request:", end=" ")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/api/repos", timeout=5)
        except urllib.error.HTTPError as e:
            print("HTTP", e.code)
        show("POST /api/repos", *call(port, "POST", "/api/repos", {"repo": REPO}))
        show("POST /api/repos (local path)", *call(port, "POST", "/api/repos", {"repo": str(APP)}))
        print("\n=== first run")
        run_and_wait(port)
        code, d = call(port, "GET", "/api/digest")
        r = d["repos"][0]
        show("GET /api/digest (first run, shortened)", code, {
            "totals": d["totals"], "repo": r["repo"], "firstRun": r["firstRun"], "counts": r["counts"],
            "new": len(r["new"]), "fixed": len(r["fixed"]), "first_new": r["new"][:1], "notes": d["notes"][:3]}, 1800)
        show("GET /api/repos", *call(port, "GET", "/api/repos"))
        print("\n=== second run")
        run_and_wait(port)
        code, d = call(port, "GET", "/api/digest")
        r = d["repos"][0]
        show("GET /api/digest (second run, shortened)", code, {
            "totals": d["totals"], "repo": r["repo"], "firstRun": r["firstRun"], "counts": r["counts"],
            "new": len(r["new"]), "fixed": len(r["fixed"]), "lastRun": d["lastRun"]}, 1800)
        show("DELETE /api/repos/" + REPO, *call(port, "DELETE", f"/api/repos/{REPO}"))
    finally:
        proc.terminate()
        proc.wait(10)


main()
