import { KIND_LABEL, KIND_ORDER, type Finding, type ScanResult } from './types';

/** Makes text from a repository safe to put on one line of Markdown. */
function plain(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replaceAll('`', "'").replace(/[<>]/g, ' ').trim();
}

/** A Markdown checklist of every finding, with the command for each. */
export function toChecklist(result: ScanResult, date = new Date()): string {
  const out: string[] = [`# Cleanup checklist for ${plain(result.repo)}`, '', `Scanned by Reap on ${date.toISOString().slice(0, 10)}. Review every item before you run its command. Unused-file results are estimates.`, ''];
  if (result.findings.length === 0) out.push('Nothing was found.', '');
  for (const kind of KIND_ORDER) {
    const items = result.findings.filter((f) => f.kind === kind);
    if (items.length === 0) continue;
    out.push(`## ${KIND_LABEL[kind].what} (${items.length})`, '');
    for (const f of items) out.push(...item(f));
  }
  if (result.notes.length > 0) {
    out.push('## Notes', '');
    for (const n of result.notes) out.push(`- ${plain(n)}`);
    out.push('');
  }
  return out.join('\n');
}

function item(f: Finding): string[] {
  const where = f.path ? `\`${plain(f.path)}${f.line ? `:${f.line}` : ''}\`` : `\`${plain(f.title)}\``;
  const lines = [`- [ ] ${where}`, `  - Why: ${plain(f.reason)}`, '  - Run:', '', '    ```sh', `    ${f.command.replace(/[\r\n]+/g, ' ')}`];
  if (f.altCommand) lines.push(`    # or: ${f.altCommand.replace(/[\r\n]+/g, ' ')}`);
  lines.push('    ```', '');
  return lines;
}
