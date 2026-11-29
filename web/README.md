# Necromancer web app

Next.js 16 front end for Necromancer. See the README in the repository root for what it does and how to run it.

- `app/` pages and API routes (`app/api/rituals`, which call the worker with the shared secret)
- `components/` the tombstone, vitality ring, log, verification panel and report
- `lib/` the event reducer, the worker client and the color palette (with contrast tests)

This is Next.js 16, which differs from older versions. Read `node_modules/next/dist/docs/` before changing routing or caching.
