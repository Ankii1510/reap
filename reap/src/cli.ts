import { resolve } from 'node:path';
import { summarizeRevive } from '../../web/src/analyzer/revive';
import { applyRevive, checklist, LocalError, revive, scan, summarizeScan } from './run';

const HELP = `reap: find the dead code of a folder, and revive removed Node.js APIs.

Usage:
  reap scan <dir> [--json] [--summary] [--offline]
  reap revive <dir> [--check] [--apply]
  reap checklist <dir> [--offline]

scan       Lists unused files, vulnerable dependencies, oversized files and old TODO, FIXME and HACK comments.
revive     Prints a patch (unified diff) for Node.js APIs that newer Node versions removed. Writes nothing unless --apply.
           --check prints one line and exits 1 when something needs fixing, 0 when not.
checklist  Prints a Markdown cleanup checklist.
--offline  Make no network request (skips the OSV.dev vulnerability check).
Exit codes: 0 fine, 1 --check found something, 2 bad input.
It only reads files. It never runs code from the folder.`;

function flags(args: string[]): { dir: string | undefined; set: Set<string>; unknown: string[] } {
  const known = new Set(['--json', '--summary', '--offline', '--check', '--apply']);
  const set = new Set<string>();
  const unknown: string[] = [];
  let dir: string | undefined;
  for (const a of args) {
    if (a.startsWith('--')) {
      if (known.has(a)) set.add(a);
      else unknown.push(a);
    } else if (dir === undefined) dir = a;
    else unknown.push(a);
  }
  return { dir, set, unknown };
}

export async function main(argv: string[], out: (s: string) => void = (s) => process.stdout.write(s), err: (s: string) => void = (s) => process.stderr.write(s)): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    out(`${HELP}\n`);
    return command ? 0 : 2;
  }
  if (!['scan', 'revive', 'checklist'].includes(command)) {
    err(`Unknown command ${JSON.stringify(command)}. Run "reap --help".\n`);
    return 2;
  }
  const { dir, set, unknown } = flags(rest);
  if (unknown.length > 0 || dir === undefined) {
    err(`${unknown.length > 0 ? `Unknown argument ${JSON.stringify(unknown[0])}. ` : 'Give a folder. '}Run "reap --help".\n`);
    return 2;
  }
  const folder = resolve(dir);
  try {
    if (command === 'scan') {
      const r = await scan(folder, { offline: set.has('--offline') });
      if (set.has('--json')) out(`${JSON.stringify({ repo: r.repo, stats: r.stats, notes: r.notes, findings: r.findings }, null, 2)}\n`);
      else if (set.has('--summary')) out(`${r.repo}: ${summarizeScan(r)}.\n`);
      else {
        out(`${r.repo}: ${summarizeScan(r)}.\nRead ${r.stats.sourceFiles} source files of ${r.stats.treeFiles}, checked ${r.stats.dependencies} dependencies.\n`);
        for (const f of r.findings) out(`  [${f.kind}] ${f.path ?? f.title}${f.line ? `:${f.line}` : ''}\n    ${f.reason}\n    ${f.command}\n`);
        for (const n of r.notes) out(`Note: ${n}\n`);
      }
      return 0;
    }
    if (command === 'revive') {
      const r = await revive(folder);
      if (set.has('--check')) {
        out(`${summarizeRevive(r)}\n`);
        return r.files.length > 0 ? 1 : 0;
      }
      if (set.has('--apply')) {
        const { written, refused } = await applyRevive(folder, r);
        out(`${summarizeRevive(r)}\nWrote ${written.length} ${written.length === 1 ? 'file' : 'files'}${written.length ? `: ${written.join(', ')}` : ''}.\n`);
        for (const x of refused) err(`Not written: ${x.path} (${x.reason})\n`);
        return refused.length > 0 ? 1 : 0;
      }
      out(r.patch === '' ? `${summarizeRevive(r)}\n` : r.patch);
      return 0;
    }
    out(`${await checklist(folder, { offline: set.has('--offline') })}\n`);
    return 0;
  } catch (e) {
    err(`${e instanceof LocalError ? e.message : `Failed: ${e instanceof Error ? e.message : String(e)}`}\n`);
    return 2;
  }
}

const invoked = process.argv[1] ?? '';
if (/(^|[/\\])(cli\.ts|reap\.mjs)$/.test(invoked)) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
