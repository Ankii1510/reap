"""engine/ must be a plain copy of ../../bin, ../../src and ../../vendor."""
import filecmp
import subprocess
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
SOURCE = APP.parent.parent  # the Reap Watch command line tool folder
DIRS = ("bin", "src", "vendor")


def differences(a: Path, b: Path):
    """Names that differ between two trees, in either direction."""
    out = []
    cmp = filecmp.dircmp(a, b)
    out += [f"only in {a}: {n}" for n in cmp.left_only]
    out += [f"only in {b}: {n}" for n in cmp.right_only]
    for n in cmp.common_files:
        if not filecmp.cmp(a / n, b / n, shallow=False):
            out.append(f"differs: {a / n}")
    for n in cmp.common_dirs:
        out += differences(a / n, b / n)
    out += [f"cannot compare: {n}" for n in cmp.funny_files]
    return out


@unittest.skipUnless(all((SOURCE / d).is_dir() for d in DIRS),
                     "source folders not next to this app (an installed copy): nothing to compare")
class EngineSyncTest(unittest.TestCase):
    def test_engine_matches_the_source_folders(self):
        problems = []
        for d in DIRS:
            self.assertTrue((APP / "engine" / d).is_dir(), f"engine/{d} is missing")
            problems += differences(SOURCE / d, APP / "engine" / d)
        self.assertEqual(problems, [], "engine/ is out of date: run scripts/sync-engine.sh")

    def test_the_comparison_notices_a_change(self):
        import tempfile
        with tempfile.TemporaryDirectory() as t:
            a, b = Path(t, "a"), Path(t, "b")
            a.mkdir(), b.mkdir()
            (a / "x").write_text("1")
            (b / "x").write_text("2")
            (b / "extra").write_text("")
            self.assertEqual(len(differences(a, b)), 2)

    def test_sync_script_is_idempotent(self):
        before = [differences(SOURCE / d, APP / "engine" / d) for d in DIRS]
        subprocess.run([str(APP / "scripts" / "sync-engine.sh")], check=True, capture_output=True, timeout=60)
        after = [differences(SOURCE / d, APP / "engine" / d) for d in DIRS]
        self.assertEqual(before, after)
        self.assertEqual(after, [[], [], []])

    def test_vendor_scanner_is_unmodified(self):
        self.assertTrue(filecmp.cmp(SOURCE / "vendor" / "reap.mjs", APP / "engine" / "vendor" / "reap.mjs", shallow=False))


if __name__ == "__main__":
    unittest.main()
