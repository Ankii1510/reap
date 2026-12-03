import { parseRepo } from './validate.mjs';
import { loadRepos, saveRepos, latestSnapshot, DataError } from './store.mjs';
import { compare } from './compare.mjs';
import { runAll } from './run.mjs';

export const HELP = `Reap Watch: scan a list of repositories with Reap and report what is new and fixed.

Usage: reap-watch <command>
  add <repo>                          watch a repository (owner/name or a local git folder)
  remove <repo>                       stop watching it
  list                                show watched repositories and last successful run
  run [--offline] [--repo <repo>]     scan, compare, write data/out/digest.md and index.html
  diff <repo>                         compare the last two snapshots of a repository
  help

Data folder: $REAP_WATCH_HOME, or ./data
Exit codes of run: 0 nothing new and serious, 1 new vulnerable dependency,
2 bad usage or invalid data, 3 every repository failed.
`;

/** Returns the exit code. Writes through `out` and `err`. */
export async function main(argv, out = console.log, err = console.error) {
  const [cmd, ...rest] = argv;
  try {
    switch (cmd) {
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        out(HELP);
        return cmd === undefined ? 2 : 0;
      case 'add': {
        if (rest.length !== 1) { err('Usage: add <repo>'); return 2; }
        const p = parseRepo(rest[0]);
        if (!p.ok) { err(`Invalid repository: ${p.error}`); return 2; }
        const repos = loadRepos();
        if (repos.includes(p.id)) { out(`${p.id} is already watched. Nothing changed.`); return 0; }
        saveRepos([...repos, p.id]);
        out(`Added ${p.id}.`);
        return 0;
      }
      case 'remove': {
        if (rest.length !== 1) { err('Usage: remove <repo>'); return 2; }
        const p = parseRepo(rest[0]);
        // A removed local folder may be gone; fall back to the raw text.
        const id = p.ok ? p.id : rest[0];
        const repos = loadRepos();
        if (!repos.includes(id)) { err(`${rest[0]} is not being watched.`); return 2; }
        saveRepos(repos.filter((r) => r !== id));
        out(`Removed ${id}.`);
        return 0;
      }
      case 'list': {
        const repos = loadRepos();
        if (!repos.length) { out('No repositories are watched.'); return 0; }
        for (const r of repos) out(`${r}  last successful run: ${latestSnapshot(r)?.scannedAt ?? 'never'}`);
        return 0;
      }
      case 'run': {
        let offline = false;
        let only = null;
        for (let i = 0; i < rest.length; i++) {
          if (rest[i] === '--offline') offline = true;
          else if (rest[i] === '--repo' && rest[i + 1] !== undefined) only = rest[++i];
          else { err(`Unknown or incomplete option: ${rest[i]}`); return 2; }
        }
        const r = await runAll({ offline, only });
        (r.code === 2 ? err : out)(r.message);
        if (r.results) {
          for (const x of r.results) if (!x.ok) err(`FAILED ${x.repo}: ${x.error}`);
        }
        return r.code;
      }
      case 'diff': {
        if (rest.length !== 1) { err('Usage: diff <repo>'); return 2; }
        const p = parseRepo(rest[0]);
        const id = p.ok ? p.id : rest[0];
        const cur = latestSnapshot(id);
        const prev = latestSnapshot(id, 1);
        if (!cur || !prev) { err(`${id} needs at least two snapshots. Run it twice first.`); return 2; }
        const c = compare(prev.scan, cur.scan);
        out(`${id}: ${prev.scannedAt} -> ${cur.scannedAt}`);
        for (const [k, v] of Object.entries(c.countChange)) out(`  ${k}: ${v.before} -> ${v.now}`);
        out(`New: ${c.new.length}`);
        for (const f of c.new) out(`  + [${f.kind}] ${f.title}`);
        out(`Fixed: ${c.fixed.length}`);
        for (const f of c.fixed) out(`  - [${f.kind}] ${f.title}`);
        out(`Unchanged: ${c.unchanged.length}`);
        return 0;
      }
      default:
        err(`Unknown command: ${String(cmd).slice(0, 40)}\n`);
        err(HELP);
        return 2;
    }
  } catch (e) {
    if (e instanceof DataError) { err(e.message); return 2; }
    err(`Unexpected error: ${e.message}`);
    return 2;
  }
}
