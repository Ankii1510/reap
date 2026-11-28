# Necromancer: technical steering

## Stack
- TypeScript everywhere. Node 24 LTS for worker and containers.
- Monorepo with npm workspaces: `web` (Next.js App Router, Tailwind), `worker` (Node), `shared` (types).
- Property-based tests with fast-check and Vitest.

## Rules
- Parse command output (JSON where available). Never trust model text for numbers in the report.
- Never execute target-repo code on the host or in a container that has network access or secrets.
- `KIRO_API_KEY` and other secrets come from environment variables only. Never log or commit them. `.env*` files are git-ignored; `.kiro/` must never be git-ignored.
- All docker invocations go through `worker/src/sandbox/docker.ts`. Pass arguments as an array, never through a shell string.
- Prefer small pure functions for scoring, patch guard and export diff, and cover them with property-based tests.
- Keep the UI readable: spooky styling must keep WCAG AA contrast.
