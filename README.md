# Necromancer

Revive abandoned npm libraries. Paste a GitHub URL, run the ritual, get a working fork and proof that the public API still behaves the same.

Built with Kiro for Kiroween 2026 (category: Resurrection).

## Status
Work in progress. See `.kiro/specs/necromancer/` for requirements, design and tasks.

## Layout
- `web/` Next.js app
- `worker/` ritual orchestrator and sandbox control
- `shared/` shared types
- `.kiro/` specs and steering used to build this project

## Develop
```bash
npm install
npm test
```

## License
MIT
