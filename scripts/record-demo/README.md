# Demo recording
Records the demo video of the live site with Playwright and builds it with ffmpeg. Narration is text-to-speech (`say`), captions are burned in.
Needs: Node.js, `npm i playwright && npx playwright install chromium` in the recording folder (default `~/.cache/rec`, or set `REC_DIR`), ffmpeg, macOS `say`.
Segment 5 (the ritual) needs `npm run dev:web`, `npm run dev:worker` and Docker. Segment 7 (Watch) needs Kiro Crew running with the Reap Watch app enabled (it logs in with `kirocrew token` and keeps only the session state).
The scripts expect the narration texts in `narr/`, rendered with `say -v Samantha -r 170 -f nX.txt -o nX.aiff`. `s5-ritual.mp4` is a clip of the ritual (already cut and sped up) that `build.py` takes as it is.
Segments, in order: s1 home, s2 sample scan, s3 revive, s4 Python repo, s5 ritual, s6 GitHub Actions run, s7 Watch (Crew dashboard), s8 Kiro files, s9 end card.
