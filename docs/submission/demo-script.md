# Demo video (2:52, English)
Devpost rules: under 3 minutes, shows the project running, public on YouTube, no third-party trademarks or copyrighted music. Upload as public on YouTube, then paste the link in the form.
The video was recorded by `scripts/record-demo` (Playwright on the live site and the Crew dashboard, ffmpeg, text-to-speech narration, captions burned in). Two files: `reap-demo.mp4` (with a synthetic voice) and `reap-demo-captions-only.mp4` (silent, so you can record your own voice from the text in `scripts/record-demo/narr/`).
| Time | Screen | Narration |
| --- | --- | --- |
| 0:00 | Home page of the live site | Every old project is a graveyard. Scan, Revive, Verify. |
| 0:16 | `/reap`, sample `haunted-express`, a zombie, Copy | Scan runs in the browser, no server, no key. Advisories from OSV.dev, and the command to fix. |
| 0:35 | Revive patch and the "not executed" box | A patch from parsing the code. It says it did not run it, so it is not proof. |
| 0:54 | `psf/requests` scanned live | Reads Python, Go, Rust, Ruby, Java. Unused files only in JS and TS. |
| 1:12 | Local ritual on `simple-node-logger` (Docker worker), sped up | Tests 45 of 49 to 49 of 49, old and new code agree: Verified. |
| 1:44 | Public GitHub Actions run, then the docs page with its numbers | The live site has no Docker, so Verify also runs in GitHub Actions. |
| 2:02 | Watch card on the home page, then the Reap Watch app in the Kiro Crew dashboard: add two repositories, Run now, first-scan digest | Reap also watches. Written by Kiro Crew from a spec. |
| 2:30 | `.kiro` folder, specs, hooks on GitHub | Built in the Kiro IDE; Reap Watch was written by Kiro Crew. |
| 2:45 | End card with both URLs | Raise the dead. Reap the rest. |
## What is real and what is not
- Everything on screen was recorded from the live site, a local run of the app with the Docker worker (the ritual, 76 seconds, sped up 7 times in the video), the Kiro Crew dashboard on this Mac (the Watch part), and GitHub pages. In the Watch part the app's old scan history was deleted first, so the run is a real first scan. "Every week an agent reads the digest" describes the two weekly jobs the app registers. The video does not show a weekly run happening.
- The Kiro part shows the files on GitHub. It is not a recording of the Kiro IDE. If you want that, record 20 seconds of the IDE yourself and replace that part.
- The voice is a computer voice. Record your own if you prefer.
- The evidence for `simple-node-logger` is mostly its 49 passing tests. The video says so in `docs/examples/simple-node-logger.md`, not in the narration.
