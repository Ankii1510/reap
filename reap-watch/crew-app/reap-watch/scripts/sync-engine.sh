#!/usr/bin/env bash
# Re-copy the Reap Watch command line tool (bin, src, vendor) from the folder
# above this app into engine/. engine/ is a plain copy: never edit it by hand.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_root="${REAP_WATCH_SOURCE:-$here/../..}"
source_root="$(cd "$source_root" && pwd)"
for d in bin src vendor; do
  [ -d "$source_root/$d" ] || { echo "missing $source_root/$d" >&2; exit 1; }
done
for d in bin src vendor; do
  rm -rf "$here/engine/$d"
  mkdir -p "$here/engine"
  cp -R "$source_root/$d" "$here/engine/$d"
done
echo "engine/ synced from $source_root"
