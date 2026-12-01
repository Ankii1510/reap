#!/usr/bin/env bash
# A repeatable run of the Necromancer skill for the demo video.
# It copies the bundled 2014-style library to a temporary folder and walks through the ritual:
# autopsy, rewrite of removed APIs, autopsy again, VERIFIED, then a quiet behavior change that UNSAFE catches.
# Needs Node.js 18 or newer, git, npm and network access (npm install, and npx node@22 for the baseline).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
S="$ROOT/.kiro/skills/necromancer/scripts/necromancer.mjs"
W="$(mktemp -d "${TMPDIR:-/tmp}/necromancer-demo.XXXXXX")"
LIB="$W/dead-lib"
GIT=(git -c user.name=demo -c user.email=demo@example.invalid)
say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }

cp -R "$ROOT/worker/fixtures/dead-lib" "$LIB"
cd "$LIB" || exit 2
"${GIT[@]}" init -q && "${GIT[@]}" add -A && "${GIT[@]}" commit -q -m original

say "1. Autopsy: how dead is it?"
node "$S" autopsy . --save "$W/before.json"

say "2. Rewrite the Node.js APIs that newer versions removed (no model, no key)"
node "$S" modernize .

say "3. Autopsy again"
node "$S" autopsy . --save "$W/after.json"

say "4. Verify: original against revived, same generated inputs"
node "$S" verify . --base HEAD --seed 4242 --save "$W/verify.json"

say "5. A change that keeps every test green but drops negative numbers"
sed -i.bak "s/typeof b === 'number' ? b : 0/typeof b === 'number' \&\& b >= 0 ? b : 0/" index.js && rm -f index.js.bak
node "$S" autopsy . | grep -E "^Tests:"
node "$S" verify . --base HEAD --seed 4242
echo "(exit code $? means UNSAFE is caught)"
git checkout -q -- index.js 2>/dev/null || true

say "Done. Files are in $W"
