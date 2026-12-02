# Demo video script (under 3:00, English, screen recording of the app running)

Rules from Devpost: under 3 minutes, shows the project running, public on YouTube, no third-party trademarks or copyrighted music. Record on your own Mac. Speak slowly. Zoom the browser to about 110%.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00 to 0:15 | Home page of the live site, cards animate | "Every old project is a graveyard. Reap shows you what is dead. Reap Verify brings it back, and proves it." |
| 0:15 to 0:55 | `/reap`, paste a real repo (for example `https://github.com/pmndrs/zustand`), scan scene, map rises | "Paste any public GitHub repo. The scan runs in my browser: no server, no key. Unused files are tombstones, vulnerable packages are zombies, long files are haunted houses, old TODOs are ghosts." |
| 0:55 to 1:15 | Click a zombie on `haunted-express`, show reason, press Copy | "Click one: why it was flagged, and the exact command. The advisories come live from OSV.dev." |
| 1:15 to 1:45 | Scroll to Revive: patch, "not executed" box, Download .patch | "Revive rewrites Node APIs that newer versions removed, by parsing the code. It gives a patch. It says clearly it did not run it, so it is not proof." |
| 1:45 to 2:15 | Terminal: `./scripts/demo-verify.sh` (see below), show `Verification: VERIFIED`, then `UNSAFE` with the differing inputs | "Proof is Reap Verify. It runs the old and the new code on the same generated inputs. Same answer: verified. A difference: unsafe, with the input that caused it." |
| 2:15 to 2:45 | Kiro IDE: `.kiro/` folder (specs, steering, hooks), then the MCP tool call `reap_scan` in chat | "I built this in Kiro. Specs first, steering for the rules I never wanted to break, hooks that check on save, and an MCP server so the agent can reap the project it is working on." |
| 2:45 to 2:55 | Live URL and repo URL on screen | "Reap is live, and the code is open. Raise the dead. Reap the rest." |

## Before you record
- `./scripts/demo-verify.sh` runs the whole Reap Verify skill on the bundled 2014-style library: autopsy (3 of 5 tests pass), rewrite of removed APIs, autopsy again (5 of 5), `VERIFIED` (336 of 336 calls the same), then a quiet change that keeps every test green and is caught as `UNSAFE` (9 differences). It takes 1 to 2 minutes and needs network. Run it once before recording, then record it and speed that part up, or cut to the two verdict screens.
- Close other tabs and notifications. Turn off the Next.js dev badge by recording the live site, not localhost.
- Silence is fine. If you add music, use only music with a license that allows it.
