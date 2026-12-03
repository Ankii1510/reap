# Social post drafts (Social Blitz Prize)

Rules: posted during the submission period, starts with `#KiroweenHackathon26`, says what you like most about Kiro and how it changed the way you build, in your own words. Submit the post URL in the form. Add an image or a short clip (the screenshots in `docs/screenshots/`). Change the wording so it sounds like you.

## X / LinkedIn (short)
#KiroweenHackathon26 I built Reap: paste a GitHub repo and it draws the dead code as a graveyard. Tombstones for unused files, zombies for vulnerable packages, ghosts for old TODOs. Runs in your browser, no key.
What I like most about Kiro: writing the requirement first ("never write outside the folder") gave me the hostile-path tests before the code existed.
Live: https://reap-web-live.vercel.app

## LinkedIn (longer)
#KiroweenHackathon26 My Kiroween project is called Reap.
It reads a public GitHub repository in your browser and puts what it finds on a graveyard map. Click a creature, see why it was flagged, copy the command. A second step, Revive, rewrites Node.js APIs that newer versions removed and gives you a patch. It says plainly that the patch was not executed, because proof needs Verify, which runs the old and new code side by side.
What changed for me with Kiro: steering turned into tests. My rule "spooky styling must keep readable contrast" became a failing test, so I could redesign the theme without fear. And a property test found a real bug in my diff generator that I would not have written an example for.
Code: https://github.com/Ankii1510/reap

## Extra line for the Crew bonus (add to any post)
I also let Kiro Crew write Reap Watch from two spec files: it watches repositories every week and says what is new. Running the finished app found a bug that Crew's own run missed, and I wrote down what I fixed by hand.
