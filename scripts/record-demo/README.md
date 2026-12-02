# Demo recording
Records the demo video of the live site with Playwright and builds it with ffmpeg. Narration is text-to-speech (`say`), captions are burned in.
Needs: Node.js, `npm i playwright && npx playwright install chromium` in a scratch folder, ffmpeg, macOS `say`. Segment 5 needs `npm run dev:web` and `npm run dev:worker` with Docker running.
The scripts expect to live in `/tmp/rec` (see the paths in `lib.mjs` and `build.py`). Narration text files are `narr/n1.txt` to `n8.txt`, rendered with `say -v Samantha -r 170 -f nX.txt -o nX.aiff`.
