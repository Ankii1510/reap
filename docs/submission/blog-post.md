# Blog post draft (publish on dev.to, Medium or Hashnode during the submission period)

Rules for the Bonus Blog Prize: published on an external blog service during the submission period, says in the text that it was written for Kiroween 2026, and about Kiro and the project. Submit the URL in the form. Tags: `kiro`, `kiroween`, `javascript`, `hackathon`.

---

# I drew my repo's dead code as a graveyard (and made a verifier that says "unsafe")

*Written for Kiroween 2026, Resurrection category. Built with Kiro.*

Every old project has a graveyard in it. Files nobody imports. A dependency with a known hole. A 900-line file. A `TODO` from 2019. And if the project is an old npm library, a bigger problem: it calls `util.isString`, which Node.js removed, so it crashes on a new Node.

I built two tools for that.

## Reap: the map
Paste a public GitHub repository. In your browser, with no server and no API key, Reap reads the file tree and the source through GitHub's API and checks dependencies against OSV.dev. Then it draws what it found: unused files are tombstones, vulnerable packages are zombies, files over 400 lines are haunted houses, and old TODO, FIXME and HACK comments are ghosts. Click one and you get the path, the reason, and a command to copy, such as `git rm -- src/old.js` or `npm uninstall lodash`.

Finding unused files without running anything is the hard part. The analyzer builds an import graph and asks which files no entry point can reach. My first version flagged 26 live files in my own monorepo, because it only read the root `package.json`. It now reads each package's entry points and each `tsconfig` path alias, and a test keeps it that way. It still calls these results estimates, because a file loaded by a computed name looks dead when it is not.

## Revive: a patch, not a promise
Revive rewrites the removed Node.js APIs (`util.isString`, `fs.F_OK` and friends) by parsing the code (`acorn` for JavaScript, Babel's parser for TypeScript). It never touches tests. In TypeScript it keeps type narrowing, which mattered: `util.isError(e)` is a type guard, and a plain boolean replacement made `e.message` stop compiling. The real TypeScript compiler caught that in a test. It prints a unified diff. Getting a diff that `git apply` really accepts took a property test: for random pairs of texts, the test applies the diff with the real `git` and checks the result equals the new text. It found a case I had not thought of, a line that gains a final line break.

Revive says clearly that the patch was **not executed**. A browser cannot run a repository, so it cannot say that behavior is unchanged.

## Verify: the proof
Verify runs the original and the revived code on the same generated inputs and says `VERIFIED` or `UNSAFE`. On a 2014-style sample library, the revived code gave the same answer on 336 of 336 calls. Then I made a change that keeps every test green but drops negative numbers. The tests still passed. Verification found 9 differences and printed the inputs, like `sum([-5, 5]): original gave 0; your version gives 5`.

## How Kiro helped
I worked in the Kiro IDE. The Verify engine and the Kiro tools were written spec first. Writing "never write outside the given folder" as a requirement produced the hostile-path tests before the code existed. Steering carried the rules I did not want to break, like "every number in the report comes from a measured command". The contrast rule became a test that fails when a color pair is hard to read, so I could change the Halloween theme freely. Reap is also three skills, an MCP server with three tools, three hooks, and a plugin that installs in Kiro and Claude Code. The full write-up, including what I did not use or check, is in the repo.

## Watch, written by Kiro Crew
Old projects get older every week, so I also wanted Reap to keep watching. I gave Kiro Crew two spec files and let it work alone: a command line tool first, then a Kiro Crew app with a dashboard page, a backend, an agent and two weekly jobs. It took about 19 minutes and 27 credits. It also showed me what unattended work costs: the first run stopped because nobody could approve its tool calls, and when I finished the app myself, running it found a sandbox rule that would have made the weekly job fail on its first Monday. I fixed that by hand. Crew wrote Reap Watch only, the rest of Reap came from the Kiro IDE. Details, with what I did not check: `docs/KIRO_USAGE.md`.
Live: https://reap-web-live.vercel.app
Code: https://github.com/Ankii1510/reap
