# Demo video script (under 3:00, English, screen recording of the app running)

Rules from Devpost: under 3 minutes, shows the project running, public on YouTube, no third-party trademarks or copyrighted music. Record on your own Mac. Speak slowly. Zoom the browser to about 110%.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00 to 0:15 | Home page of the live site, cards animate | "Every old project is a graveyard. Reap shows you what is dead. Reap Verify brings it back, and proves it." |
| 0:15 to 0:55 | `/reap`, paste `https://github.com/nehaiqoo-source/detour` (a real Next.js and Rust project), scan scene, map rises with 2 tombstones. Click `video/src/Composition.tsx` | "This is a real project of mine. Reap reads it in my browser, no server, no key. It found two dead files. This one, `Composition.tsx`, is an old copy of `Root.tsx` that nothing imports. And the command to remove it is right there." |
| 0:55 to 1:15 | Click a zombie on `haunted-express`, show reason, press Copy | "Click one: why it was flagged, and the exact command. The advisories come live from OSV.dev." |
| 1:15 to 1:45 | Scroll to Revive: patch, "not executed" box, Download .patch | "Revive rewrites Node APIs that newer versions removed, by parsing the code. It gives a patch. It says clearly it did not run it, so it is not proof." |
| 1:45 to 2:25 | The ritual page at `localhost:3000` (worker and Docker running): paste `https://github.com/darrylwest/simple-node-logger`, press Begin the ritual. Show tests `45 of 49` to `49 of 49`, the score 54 to 63, and the green `Verified` card. Then the one changed line in the patch | "Proof is Reap Verify. It runs the old and the new code on the same generated inputs. Same answer: verified. A difference: unsafe, with the input that caused it." |
| 2:25 to 2:50 | Kiro IDE: `.kiro/` folder (specs, steering, hooks), then the MCP tool call `reap_scan` in chat | "I built this in Kiro. Specs first, steering for the rules I never wanted to break, hooks that check on save, and an MCP server so the agent can reap the project it is working on." |
| 2:50 to 2:58 | Live URL and repo URL on screen | "Reap is live, and the code is open. Raise the dead. Reap the rest." |

## About the demo repository
`nehaiqoo-source/detour` gives two true findings that were checked by hand: `video/src/Composition.tsx` (its `MyComposition` is imported nowhere, and `Root.tsx` has the same content) and `src/components/ui/separator.tsx` (a shadcn component nothing imports). It has no vulnerable packages, no long files and no old comments, and no removed Node.js APIs, so its map is small. For a fuller map, scan a bigger repository next (for example `pmndrs/zustand`, or the bundled `haunted-express` sample, which also has a Revive patch). Say plainly which is which.

## About the real library
`simple-node-logger` is a real npm library (about 28,500 downloads a week, last release August 2021). Its tests fail on Node 24 only because of `util.isDate`, which Reap rewrites. Run it in the web app with the worker (Docker), not with the skill: its exports write log files. The result is saved in `docs/examples/simple-node-logger.md`. A ritual takes 2 to 3 minutes, so start it before you record, or speed that part up. Say plainly that the evidence here is mostly the 49 passing tests.

The bundled `./scripts/demo-verify.sh` (a small 2014-style library with an `UNSAFE` case) is the second option, if you want to show `UNSAFE` too.

## Before you record
- `./scripts/demo-verify.sh` runs the whole Reap Verify skill on the bundled 2014-style library: autopsy (3 of 5 tests pass), rewrite of removed APIs, autopsy again (5 of 5), `VERIFIED` (336 of 336 calls the same), then a quiet change that keeps every test green and is caught as `UNSAFE` (9 differences). It takes 1 to 2 minutes and needs network. Run it once before recording, then record it and speed that part up, or cut to the two verdict screens.
- Close other tabs and notifications. Turn off the Next.js dev badge by recording the live site, not localhost.
- Silence is fine. If you add music, use only music with a license that allows it.
