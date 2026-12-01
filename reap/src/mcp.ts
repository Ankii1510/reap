import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { summarizeRevive } from '../../web/src/analyzer/revive';
import { applyRevive, checklist, LocalError, revive, scan, summarizeScan } from './run';

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean };

const text = (t: string): Result => ({ content: [{ type: 'text', text: t }] });

/** Turns anything that goes wrong into a tool result, so that one bad call never stops the server. */
async function guarded(fn: () => Promise<string>): Promise<Result> {
  try {
    return text(await fn());
  } catch (e) {
    const message = e instanceof LocalError ? e.message : `Reap failed: ${e instanceof Error ? e.message : String(e)}`;
    return { content: [{ type: 'text', text: message }], isError: true };
  }
}

export function createServer(): McpServer {
  const server = new McpServer({ name: 'reap', version: '0.1.0' });
  const path = z.string().min(1).describe('Absolute path of the folder to read, usually the project root.');

  server.registerTool(
    'reap_scan',
    {
      title: 'Scan a folder for dead code',
      description:
        'Finds unused files, vulnerable npm dependencies, files over 400 lines, and TODO, FIXME and HACK comments in files that have not changed for a year. Read only. Unused files are estimates.',
      inputSchema: { path, offline: z.boolean().optional().describe('Make no network request. Skips the vulnerability check.') },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ path: p, offline }) =>
      guarded(async () => {
        const r = await scan(p, { offline });
        return JSON.stringify({ summary: summarizeScan(r), repo: r.repo, stats: r.stats, notes: r.notes, findings: r.findings }, null, 2);
      }),
  );

  server.registerTool(
    'reap_revive',
    {
      title: 'Fix removed Node.js APIs',
      description:
        'Rewrites Node.js APIs that newer Node versions removed or deprecated (util.isString and similar, fs.F_OK and similar) in plain JavaScript files. Returns a unified diff and writes nothing unless apply is true. Test files and TypeScript files are never changed. The result is not executed, so it is not proof that behavior is unchanged.',
      inputSchema: { path, apply: z.boolean().optional().describe('Write the changes to disk. Default false (dry run).') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ path: p, apply }) =>
      guarded(async () => {
        const r = await revive(p);
        if (!apply) return r.patch === '' ? summarizeRevive(r) : `${summarizeRevive(r)}\n\n${r.patch}`;
        const { written, refused } = await applyRevive(p, r);
        return JSON.stringify({ summary: summarizeRevive(r), written, refused }, null, 2);
      }),
  );

  server.registerTool(
    'reap_checklist',
    {
      title: 'Markdown cleanup checklist',
      description: 'The same findings as reap_scan, as a Markdown checklist with a command for each item. Read only.',
      inputSchema: { path, offline: z.boolean().optional().describe('Make no network request.') },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ path: p, offline }) => guarded(() => checklist(p, { offline })),
  );

  return server;
}

const invoked = process.argv[1] ?? '';
if (/(^|[/\\])(mcp\.ts|reap-mcp\.mjs)$/.test(invoked)) {
  createServer()
    .connect(new StdioServerTransport())
    .catch((e: unknown) => {
      process.stderr.write(`Reap MCP server failed to start: ${e instanceof Error ? e.message : String(e)}\n`);
      process.exitCode = 1;
    });
}
