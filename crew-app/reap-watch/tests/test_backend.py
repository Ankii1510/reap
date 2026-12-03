"""Backend tests. No network: the CLI is replaced by a fake script (REAP_WATCH_CLI)."""
import hashlib
import hmac
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
import core  # noqa: E402
import server  # noqa: E402

NODE = shutil.which("node")

FAKE_CLI = r"""
import { appendFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const home = process.env.REAP_WATCH_HOME;
const [cmd, ...rest] = process.argv.slice(2);
appendFileSync(join(home, 'argv.log'), JSON.stringify(process.argv.slice(2)) + '\n');
const file = join(home, 'repos.json');
const repos = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).repos : [];
if (cmd === 'add') { if (!repos.includes(rest[0])) repos.push(rest[0]); writeFileSync(file, JSON.stringify({ repos })); console.log('Added ' + rest[0]); }
else if (cmd === 'remove') { writeFileSync(file, JSON.stringify({ repos: repos.filter((r) => r !== rest[0]) })); console.log('Removed ' + rest[0]); }
else if (cmd === 'run') {
  const release = join(home, 'release');
  const t0 = Date.now();
  while (!existsSync(release) && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 25));
  console.error('FAILED bad/repo: clone failed');
  console.log('1 repositories, 0 failed, 1 new vulnerable dependencies. Digest: x');
  process.exit(1);
} else process.exit(2);
"""


def finding(kind, path, **extra):
    return {"id": f"{kind}:{path}", "kind": kind, "title": path, "path": path,
            "reason": f"reason for {path}", "command": f"echo {path}", **extra}


def write_snapshot(home, repo, stamp, findings, notes=(), vuln_skipped=False):
    d = Path(home) / "history" / core.safe_name(repo)
    d.mkdir(parents=True, exist_ok=True)
    doc = {"repo": repo, "scannedAt": stamp, "offline": False, "vulnSkipped": vuln_skipped,
           "scan": {"repo": repo, "stats": {"treeFiles": 3}, "notes": list(notes), "findings": findings}}
    (d / (stamp.replace(":", "-") + ".json")).write_text(json.dumps(doc))


@unittest.skipUnless(NODE, "node is needed for the fake CLI")
class BackendTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="reap-watch-test-")
        self.home = Path(self.tmp) / "data"
        self.home.mkdir()
        (Path(self.tmp) / "fake-cli.mjs").write_text(FAKE_CLI)
        patcher = mock.patch.dict(os.environ, {
            "REAP_WATCH_HOME": str(self.home),
            "REAP_WATCH_CLI": str(Path(self.tmp) / "fake-cli.mjs"),
            "REAP_WATCH_ALLOW_UNSIGNED": "1",
        })
        patcher.start()
        os.environ.pop("KIROCREW_PROXY_SECRET", None)
        self.addCleanup(patcher.stop)
        server.RUNS = core.RunManager()
        self.httpd = server.make_server(0)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.addCleanup(lambda: (self.home / "release").write_text("x"))  # never leave a run waiting

    def call(self, method, path, body=None, headers=None, raw=None):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, method=method,
                                     headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read())
            finally:
                e.close()

    def argv_log(self):
        f = self.home / "argv.log"
        return [json.loads(x) for x in f.read_text().splitlines()] if f.exists() else []

    # --- binding and health
    def test_binds_to_loopback_only(self):
        self.assertEqual(self.httpd.server_address[0], "127.0.0.1")

    def test_health(self):
        self.assertEqual(self.call("GET", "/health"), (200, {"status": "ok", "app": "reap-watch"}))

    def test_paths_work_with_and_without_proxy_prefix(self):
        for p in ("/api/repos", "/repos", "/apps/reap-watch/api/repos", "/api/apps/reap-watch/repos"):
            self.assertEqual(self.call("GET", p), (200, {"repos": []}), p)
        self.assertEqual(self.call("GET", "/api/nothing")[0], 404)
        self.assertEqual(self.call("PUT", "/api/repos")[0], 405)

    # --- input validation
    def test_add_rejects_bad_names_and_never_calls_the_cli(self):
        bad = ["", "psf", "psf/requests/extra", "../etc/passwd", "a/..", "a..b/c", "a/b;ls", "a/b c",
               "-x/y z", "/etc", str(ROOT), ".", "a/b\n", "a/b\0", "x" * 300 + "/y", 5, None, ["a/b"]]
        for value in bad:
            code, doc = self.call("POST", "/api/repos", {"repo": value})
            self.assertEqual(code, 400, repr(value))
            self.assertIn("error", doc)
        self.assertEqual(self.call("POST", "/api/repos", raw=b"not json")[0], 400)
        self.assertEqual(self.call("POST", "/api/repos", raw=b"[1]")[0], 400)
        self.assertEqual(self.call("POST", "/api/repos", {})[0], 400)
        self.assertEqual(self.argv_log(), [])

    def test_local_paths_are_not_accepted_even_when_they_are_git_repos(self):
        repo = Path(self.tmp) / "localrepo"
        (repo / ".git").mkdir(parents=True)
        self.assertEqual(self.call("POST", "/api/repos", {"repo": str(repo)})[0], 400)
        self.assertEqual(self.argv_log(), [])

    def test_body_too_large(self):
        self.assertEqual(self.call("POST", "/api/repos", raw=b"x" * 5000)[0], 413)

    def test_name_rule_matches_the_cli_rule(self):
        for ok in ("psf/requests", "a.b/c_d-e", "A1/B2", "-a/b"):
            self.assertTrue(core.valid_repo_name(ok), ok)
        for bad in ("a", "a/b/c", "a/", "/b", "a//b", "a/b..c", "a b/c", "a/b\n", "a\n/b"):
            self.assertFalse(core.valid_repo_name(bad), bad)

    # --- add / remove through the CLI, with an argument list
    def test_add_list_remove(self):
        self.assertEqual(self.call("POST", "/api/repos", {"repo": "psf/requests"})[0], 200)
        self.assertEqual(self.call("POST", "/api/repos", {"repo": "psf/requests"})[0], 200)  # twice is fine
        code, doc = self.call("GET", "/api/repos")
        self.assertEqual([r["repo"] for r in doc["repos"]], ["psf/requests"])
        self.assertEqual(doc["repos"][0]["lastRun"], None)
        self.assertEqual(doc["repos"][0]["status"], "never run")
        self.assertEqual(self.call("DELETE", "/api/repos/psf/requests")[0], 200)
        self.assertEqual(self.call("GET", "/api/repos")[1], {"repos": []})
        self.assertEqual(self.call("DELETE", "/api/repos/psf/requests")[0], 404)
        self.assertEqual(self.call("DELETE", "/api/repos/..%2F..%2Fetc")[0], 400)
        self.assertEqual(self.call("DELETE", "/api/repos/a/b/c")[0], 400)
        self.assertEqual(self.argv_log()[0], ["add", "psf/requests"])

    def test_cli_is_called_with_an_argument_list_not_a_shell(self):
        calls = []

        def fake_run(argv, **kw):
            calls.append((argv, kw))
            return subprocess.CompletedProcess(argv, 0, "ok", "")

        with mock.patch.object(core.subprocess, "run", fake_run):
            core.run_cli(["add", "psf/requests"], 5)
        argv, kw = calls[0]
        self.assertIsInstance(argv, list)
        self.assertEqual(argv[1:], [core.cli_path(), "add", "psf/requests"])
        self.assertFalse(kw.get("shell"))
        self.assertEqual(kw["timeout"], 5)
        self.assertEqual(os.path.realpath(kw["env"]["REAP_WATCH_HOME"]), os.path.realpath(str(self.home)))  # macOS: /var is a link to /private/var
        self.assertEqual(os.path.realpath(argv[1]), os.path.realpath(str(Path(self.tmp) / "fake-cli.mjs")))  # the env var chose the CLI

    def test_cli_timeout_is_reported_not_raised(self):
        with mock.patch.object(core.subprocess, "run",
                               side_effect=subprocess.TimeoutExpired(["x"], 1)):
            res = core.run_cli(["run"], 1)
        self.assertEqual(res["code"], 124)

    def test_default_cli_is_the_bundled_engine(self):
        with mock.patch.dict(os.environ):
            os.environ.pop("REAP_WATCH_CLI")
            self.assertTrue(core.cli_path().endswith(os.path.join("engine", "bin", "reap-watch.mjs")))

    # --- run: one at a time
    def test_run_needs_a_repository(self):
        self.assertEqual(self.call("POST", "/api/run", {})[0], 400)

    def wait_until_done(self):
        for _ in range(400):
            code, doc = self.call("GET", "/api/run")
            if not doc["running"]:
                return doc
            time.sleep(0.05)
        self.fail("run did not finish")

    def test_second_run_while_running_gets_409(self):
        self.call("POST", "/api/repos", {"repo": "psf/requests"})
        code, doc = self.call("POST", "/api/run", {})
        self.assertEqual((code, doc["started"]), (202, True))
        self.assertTrue(self.call("GET", "/api/run")[1]["running"])
        code, doc = self.call("POST", "/api/run", {})
        self.assertEqual(code, 409)
        self.assertTrue(doc["running"])
        (self.home / "release").write_text("go")
        done = self.wait_until_done()
        self.assertEqual(done["last"]["exitCode"], 1)
        self.assertIn("1 new vulnerable", done["last"]["summary"])
        self.assertEqual(done["last"]["failures"], {"bad/repo": "clone failed"})
        # after it finished, a new run is accepted again
        self.assertEqual(self.call("POST", "/api/run", {})[0], 202)
        self.wait_until_done()
        runs = [a for a in self.argv_log() if a[0] == "run"]
        self.assertEqual(runs, [["run"], ["run"]])

    def test_run_passes_offline_and_rejects_other_options(self):
        self.call("POST", "/api/repos", {"repo": "psf/requests"})
        (self.home / "release").write_text("go")
        self.assertEqual(self.call("POST", "/api/run", {"offline": "yes"})[0], 400)
        self.assertEqual(self.call("POST", "/api/run", {"offline": True})[0], 202)
        self.wait_until_done()
        self.assertIn(["run", "--offline"], self.argv_log())

    def test_run_writes_the_digest_for_the_agent(self):
        self.call("POST", "/api/repos", {"repo": "psf/requests"})
        write_snapshot(self.home, "psf/requests", "2026-12-01T00:00:00.000Z", [finding("old-comment", "a.py")])
        (self.home / "release").write_text("go")
        self.call("POST", "/api/run", {})
        self.wait_until_done()
        saved = json.loads((self.home / "agent" / "digest.json").read_text())
        self.assertEqual(saved["repos"][0]["repo"], "psf/requests")
        self.assertEqual(saved["lastRun"]["exitCode"], 1)

    # --- digest
    def test_digest_shape_new_and_fixed(self):
        repo = "psf/requests"
        self.call("POST", "/api/repos", {"repo": repo})
        write_snapshot(self.home, repo, "2026-12-01T00:00:00.000Z",
                       [finding("oversized-file", "big.py"), finding("old-comment", "old.py")],
                       notes=["Unused files are found only in JavaScript and TypeScript."])
        write_snapshot(self.home, repo, "2026-12-02T00:00:00.000Z",
                       [finding("oversized-file", "big.py"),
                        finding("vulnerable-dependency", "lodash@1.0.0", command="npm update lodash")],
                       notes=["Unused files are found only in JavaScript and TypeScript."])
        code, d = self.call("GET", "/api/digest")
        self.assertEqual(code, 200)
        r = d["repos"][0]
        self.assertEqual(r["repo"], repo)
        self.assertEqual(r["scannedAt"], "2026-12-02T00:00:00.000Z")
        self.assertFalse(r["firstRun"])
        self.assertEqual(r["counts"]["oversized-file"], 1)
        self.assertEqual(r["counts"]["vulnerable-dependency"], 1)
        self.assertEqual([f["id"] for f in r["new"]], ["vulnerable-dependency:lodash@1.0.0"])
        self.assertEqual(r["new"][0]["command"], "npm update lodash")
        self.assertEqual([f["id"] for f in r["fixed"]], ["old-comment:old.py"])
        self.assertEqual(r["fixed"][0]["reason"], "reason for old.py")
        self.assertEqual(r["fixed"][0]["command"], "echo old.py")
        self.assertEqual(d["totals"]["new"], 1)
        self.assertEqual(d["totals"]["newVulnerableDependencies"], 1)
        self.assertTrue(any("only reads files" in n for n in d["notes"]))
        self.assertTrue(any("only in JavaScript" in n for n in d["notes"]))
        self.assertTrue(any("needs the network" in n for n in d["notes"]))

    def test_nothing_new_on_a_second_identical_scan(self):
        repo = "a/b"
        self.call("POST", "/api/repos", {"repo": repo})
        same = [finding("oversized-file", "big.py")]
        write_snapshot(self.home, repo, "2026-12-01T00:00:00.000Z", same)
        write_snapshot(self.home, repo, "2026-12-02T00:00:00.000Z", same)
        r = self.call("GET", "/api/digest")[1]["repos"][0]
        self.assertEqual((r["new"], r["fixed"]), ([], []))

    def test_first_scan_lists_everything_as_new_and_says_so(self):
        self.call("POST", "/api/repos", {"repo": "a/b"})
        write_snapshot(self.home, "a/b", "2026-12-01T00:00:00.000Z", [finding("old-comment", "x.py")])
        r = self.call("GET", "/api/digest")[1]["repos"][0]
        self.assertTrue(r["firstRun"])
        self.assertEqual(len(r["new"]), 1)

    def test_skipped_vulnerability_check_is_not_reported_as_fixed(self):
        repo = "a/b"
        self.call("POST", "/api/repos", {"repo": repo})
        write_snapshot(self.home, repo, "2026-12-01T00:00:00.000Z", [finding("vulnerable-dependency", "x@1")])
        write_snapshot(self.home, repo, "2026-12-02T00:00:00.000Z", [], vuln_skipped=True)
        d = self.call("GET", "/api/digest")[1]
        self.assertEqual(d["repos"][0]["fixed"], [])
        self.assertTrue(any("did not run" in n for n in d["repos"][0]["notes"]))

    def test_unreadable_snapshots_are_skipped(self):
        self.call("POST", "/api/repos", {"repo": "a/b"})
        write_snapshot(self.home, "a/b", "2026-12-01T00:00:00.000Z", [])
        d = self.home / "history" / core.safe_name("a/b")
        (d / "2026-12-09T00-00-00.000Z.json").write_text("{broken")
        self.assertEqual(self.call("GET", "/api/digest")[1]["repos"][0]["scannedAt"], "2026-12-01T00:00:00.000Z")

    def test_digest_with_no_repositories(self):
        d = self.call("GET", "/api/digest")[1]
        self.assertEqual(d["repos"], [])
        self.assertEqual(d["totals"]["repos"], 0)
        self.assertTrue(d["notes"])

    # --- request signature
    def test_requests_need_the_gateway_signature_when_a_secret_is_set(self):
        os.environ["KIROCREW_PROXY_SECRET"] = "s3cret"
        os.environ.pop("REAP_WATCH_ALLOW_UNSIGNED")
        self.assertEqual(self.call("GET", "/health")[0], 200)  # the health probe is unsigned
        self.assertEqual(self.call("GET", "/api/repos")[0], 401)
        self.assertEqual(self.call("GET", "/api/repos", headers={"X-KiroCrew-Proxy": "1:abc"})[0], 401)

        def sign(method, target, body=b"", ts=None):
            ts = str(int(time.time()) if ts is None else ts)
            msg = f"{ts}:{method}:{target}:{hashlib.sha256(body).hexdigest()}"
            return {"X-KiroCrew-Proxy": ts + ":" + hmac.new(b"s3cret", msg.encode(), hashlib.sha256).hexdigest()}

        self.assertEqual(self.call("GET", "/api/repos", headers=sign("GET", "/api/repos"))[0], 200)
        self.assertEqual(self.call("GET", "/api/repos", headers=sign("GET", "/api/repos", ts=time.time() - 600))[0], 401)
        self.assertEqual(self.call("GET", "/api/repos", headers=sign("POST", "/api/repos"))[0], 401)
        body = b'{"repo": "a/b"}'
        self.assertEqual(self.call("POST", "/api/repos", raw=body, headers=sign("POST", "/api/repos", body))[0], 200)
        self.assertEqual(self.call("POST", "/api/repos", raw=b'{"repo": "c/d"}',
                                   headers=sign("POST", "/api/repos", body))[0], 401)

    def test_no_secret_and_no_override_refuses_everything_but_health(self):
        os.environ.pop("REAP_WATCH_ALLOW_UNSIGNED")
        self.assertEqual(self.call("GET", "/api/repos")[0], 401)


@unittest.skipUnless(NODE, "node is needed")
class EngineParityTest(unittest.TestCase):
    """The Python twins agree with the real engine (offline, no clone)."""

    def test_safe_name_matches_the_engine(self):
        names = ["psf/requests", "a.b/c_d-e", ".x/y", "owner/" + "n" * 90]
        code = ("import {safeName} from '%s';"
                "console.log(JSON.stringify(%s.map(safeName)))" % (
                    (ROOT / "engine/src/store.mjs").as_uri(), json.dumps(names)))
        out = subprocess.run([NODE, "--input-type=module", "-e", code], capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(json.loads(out.stdout), [core.safe_name(n) for n in names])

    def test_name_rule_matches_the_engine(self):
        names = ["psf/requests", "a", "a/b/c", "a/..", "a..b/c", "-a/b", "a/b c", "a/b;c", "./x", "a/", "a/b\n"]
        code = ("import {isGithubName} from '%s';"
                "console.log(JSON.stringify(%s.map(isGithubName)))" % (
                    (ROOT / "engine/src/validate.mjs").as_uri(), json.dumps(names)))
        out = subprocess.run([NODE, "--input-type=module", "-e", code], capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(json.loads(out.stdout), [core.valid_repo_name(n) for n in names])

    def test_real_cli_add_list_remove_in_a_temp_home(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"REAP_WATCH_HOME": home}):
            os.environ.pop("REAP_WATCH_CLI", None)
            self.assertEqual(core.run_cli(["add", "psf/requests"], 30)["code"], 0)
            self.assertEqual(core.load_repos(), ["psf/requests"])
            self.assertEqual(core.run_cli(["remove", "psf/requests"], 30)["code"], 0)
            self.assertEqual(core.load_repos(), [])


if __name__ == "__main__":
    unittest.main()
