import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { OpenAiCompatEngine, trimContext } from './openaiCompat';
import { RepoTools, resolveInside } from './repoTools';

// ---------- RepoTools ----------

describe('RepoTools', () => {
  const base = mkdtempSync(join(tmpdir(), 'necro-tools-'));
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  const outside = join(base, 'outside');
  mkdirSync(outside);
  writeFileSync(join(outside, 'secret.txt'), 'TOP-SECRET');

  let root = '';
  let tools: RepoTools;
  let n = 0;
  beforeEach(() => {
    root = join(base, `repo${n++}`);
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'test'));
    mkdirSync(join(root, '.git'));
    mkdirSync(join(root, 'node_modules', 'dep'), { recursive: true });
    writeFileSync(join(root, 'index.js'), 'line one\nline two\nline three\n');
    writeFileSync(join(root, 'src', 'a.js'), 'const needle = 1;\nconst other = 2;\n');
    writeFileSync(join(root, 'test', 'a.test.js'), 'needle in tests\n');
    writeFileSync(join(root, 'node_modules', 'dep', 'x.js'), 'needle in deps\n');
    writeFileSync(join(root, '.git', 'config'), 'needle in git\n');
    writeFileSync(join(root, 'image.bin'), Buffer.from([1, 2, 0, 3]));
    tools = new RepoTools(root);
  });

  it('lists files and hides .git and node_modules', () => {
    const out = tools.run('list_files', {});
    expect(out).toContain('index.js (');
    expect(out).toContain('src/');
    expect(out).not.toContain('node_modules');
    expect(out).not.toContain('.git');
  });

  it('reads with line numbers and honors ranges', () => {
    expect(tools.run('read_file', { path: 'index.js' })).toContain('1: line one\n2: line two');
    const part = tools.run('read_file', { path: 'index.js', start_line: 2, end_line: 2 });
    expect(part).toContain('2: line two');
    expect(part).not.toContain('line one');
    expect(tools.run('read_file', { path: 'index.js', start_line: 99 })).toContain('error: file has only');
    expect(tools.run('read_file', { path: 'image.bin' })).toBe('error: binary file');
    expect(tools.run('read_file', { path: 'missing.js' })).toMatch(/^error:/);
  });

  it('searches for literal text and skips hidden folders', () => {
    const out = tools.run('grep', { text: 'needle' });
    expect(out).toContain('src/a.js:1:');
    expect(out).toContain('test/a.test.js:1:');
    expect(out).not.toContain('node_modules');
    expect(out).not.toContain('.git');
    expect(tools.run('grep', { text: 'nothing-here' })).toBe('no matches');
    expect(tools.run('grep', { text: '' })).toMatch(/^error:/);
  });

  it('replaces exactly one occurrence', () => {
    expect(tools.run('replace_in_file', { path: 'index.js', old: 'line two', new: 'LINE 2' })).toContain('ok:');
    expect(readFileSync(join(root, 'index.js'), 'utf8')).toContain('LINE 2');
    expect(tools.run('replace_in_file', { path: 'index.js', old: 'zzz', new: 'x' })).toContain('not found');
    writeFileSync(join(root, 'dup.js'), 'a a');
    expect(tools.run('replace_in_file', { path: 'dup.js', old: 'a', new: 'b' })).toContain('2 times');
    expect(tools.run('replace_in_file', { path: 'index.js', old: '', new: 'b' })).toMatch(/^error:/);
  });

  it('writes new files, including in new folders', () => {
    expect(tools.run('write_file', { path: 'lib/new.js', content: 'x' })).toContain('ok: wrote lib/new.js');
    expect(readFileSync(join(root, 'lib', 'new.js'), 'utf8')).toBe('x');
    expect(tools.run('write_file', { path: 'big.js', content: 'x'.repeat(300_000) })).toContain('too large');
  });

  it('refuses test files, lockfiles, git internals and node_modules', () => {
    for (const path of ['test/a.test.js', 'src/b.spec.js', 'package-lock.json', '.git/config', 'node_modules/dep/x.js']) {
      expect(tools.run('write_file', { path, content: 'x' }), path).toMatch(/^error:/);
    }
    expect(readFileSync(join(root, 'test', 'a.test.js'), 'utf8')).toBe('needle in tests\n');
  });

  it('refuses paths that leave the repo, however they are written', () => {
    for (const path of ['../outside/secret.txt', '/etc/passwd', 'src/../../outside/secret.txt', '..', '']) {
      expect(tools.run('read_file', { path }), path).toMatch(/^error:/);
    }
    expect(tools.run('read_file', {})).toMatch(/^error:/);
    expect(tools.run('read_file', { path: 5 })).toMatch(/^error:/);
  });

  it('does not follow symlinks out of the repo, for reads or writes', () => {
    symlinkSync(join(outside, 'secret.txt'), join(root, 'link.txt'));
    symlinkSync(outside, join(root, 'linkdir'));
    symlinkSync(join(root, 'index.js'), join(root, 'inner-link.js'));
    expect(tools.run('read_file', { path: 'link.txt' })).toContain('leaves the repository');
    expect(tools.run('read_file', { path: 'linkdir/secret.txt' })).toContain('leaves the repository');
    expect(tools.run('write_file', { path: 'link.txt', content: 'pwned' })).toMatch(/^error:/);
    expect(tools.run('write_file', { path: 'linkdir/new.js', content: 'pwned' })).toMatch(/^error:/);
    expect(tools.run('grep', { text: 'TOP-SECRET' })).toBe('no matches');
    expect(readFileSync(join(outside, 'secret.txt'), 'utf8')).toBe('TOP-SECRET');
    expect(tools.run('read_file', { path: 'inner-link.js' })).toContain('line one'); // inside the repo is fine
    expect(tools.run('write_file', { path: 'inner-link.js', content: 'x' })).toContain('symlink');
  });

  it('answers unknown tools and bad input with errors, never exceptions', () => {
    expect(tools.run('rm_rf', {})).toContain('unknown tool');
    expect(tools.run('read_file', { path: 'src' })).toMatch(/^error:/);
    expect(tools.run('list_files', { path: 'index.js' })).toMatch(/^error:/);
  });
});

describe('resolveInside', () => {
  it('never returns a path outside the root (property)', () => {
    const root = join(tmpdir(), 'some-root');
    const piece = fc.constantFrom('a', 'b.js', '..', '.', '...', 'node_modules', '.git', '/', '//', '\\', '~', '%2e%2e');
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 8 }), fc.string(), (parts, extra) => {
        for (const candidate of [parts.join('/'), parts.join(''), extra, `${extra}/${parts.join('/')}`]) {
          const r = resolveInside(root, candidate);
          if (r !== null) expect(r === root || r.startsWith(root + sep)).toBe(true);
        }
      }),
    );
  });
});

// ---------- engine against a fake OpenAI-compatible server ----------

interface Seen {
  headers: Record<string, string | string[] | undefined>;
  body: { model: string; messages: { role: string; content: string | null; tool_calls?: unknown }[]; tools: unknown[] };
}
type Reply = { status?: number; json?: unknown; delayMs?: number; routedVia?: string };

const call = (name: string, args: unknown, id = 'c1') => ({
  id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
});
const toolReply = (...calls: ReturnType<typeof call>[]): Reply => ({
  json: { choices: [{ message: { role: 'assistant', content: null, tool_calls: calls } }] }, routedVia: 'groq/llama-test',
});
const textReply = (text: string): Reply => ({
  json: { choices: [{ message: { role: 'assistant', content: text } }] }, routedVia: 'groq/llama-test',
});

describe('OpenAiCompatEngine', () => {
  const API_KEY = 'freellmapi-test-key-123';
  let server: Server | null = null;
  let repo = '';
  const seen: Seen[] = [];

  async function fakeLlm(next: (i: number, req: Seen) => Reply): Promise<string> {
    seen.length = 0;
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const s: Seen = { headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
        seen.push(s);
        const r = next(seen.length - 1, s);
        setTimeout(() => {
          res.writeHead(r.status ?? 200, { 'content-type': 'application/json', ...(r.routedVia ? { 'x-routed-via': r.routedVia } : {}) });
          res.end(JSON.stringify(r.json ?? {}));
        }, r.delayMs ?? 0);
      });
    });
    await new Promise<void>((ok) => server?.listen(0, '127.0.0.1', ok));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  }

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'necro-engine-'));
    writeFileSync(join(repo, 'index.js'), "var util = require('util');\nexports.f = util.isString;\n");
    writeFileSync(join(tmpdir(), 'necro-engine-secret.txt'), 'OUTSIDE-SECRET');
  });
  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
    server = null;
    rmSync(repo, { recursive: true, force: true });
    rmSync(join(tmpdir(), 'necro-engine-secret.txt'), { force: true });
  });

  const run = (baseUrl: string, over: Partial<ConstructorParameters<typeof OpenAiCompatEngine>[0]> = {}, budgetSecs = 30) =>
    new OpenAiCompatEngine({ baseUrl, apiKey: API_KEY, ...over }).fix({ workdir: repo, prompt: 'Fix the failing code.', budgetSecs });

  it('reads, edits and answers, sending the key and the tools to the endpoint', async () => {
    const url = await fakeLlm((i) =>
      i === 0 ? toolReply(call('read_file', { path: 'index.js' }))
      : i === 1 ? toolReply(call('replace_in_file', { path: 'index.js', old: 'util.isString', new: 'null' }))
      : textReply('Replaced the removed helper.'),
    );
    const out = await run(url);
    expect(readFileSync(join(repo, 'index.js'), 'utf8')).toContain('exports.f = null;');
    expect(out).toMatchObject({ exitCode: 0, timedOut: false });
    expect(out.summary).toContain('Replaced the removed helper.');
    expect(out.summary).toContain('served by groq/llama-test');
    expect(seen).toHaveLength(3);
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(seen[0]?.body.model).toBe('auto');
    expect(seen[0]?.body.tools).toHaveLength(5);
    expect(seen[0]?.body.messages.map((m) => m.role)).toEqual(['system', 'user']);
    const toolMsg = seen[1]?.body.messages.at(-1);
    expect(toolMsg?.role).toBe('tool');
    expect(toolMsg?.content).toContain('1: var util = require');
  });

  it('keeps files outside the repo away from the model, and refuses test edits', async () => {
    mkdirSync(join(repo, 'test'));
    writeFileSync(join(repo, 'test', 'x.test.js'), 'original test');
    const url = await fakeLlm((i) =>
      i === 0
        ? toolReply(
            call('read_file', { path: '../necro-engine-secret.txt' }, 'a'),
            call('read_file', { path: join(tmpdir(), 'necro-engine-secret.txt') }, 'b'),
            call('write_file', { path: 'test/x.test.js', content: 'cheat' }, 'c'),
          )
        : textReply('done'),
    );
    await run(url);
    const results = seen[1]?.body.messages.filter((m) => m.role === 'tool').map((m) => m.content) ?? [];
    expect(results).toHaveLength(3);
    for (const r of results) expect(r).toMatch(/^error:/);
    expect(JSON.stringify(seen)).not.toContain('OUTSIDE-SECRET');
    expect(readFileSync(join(repo, 'test', 'x.test.js'), 'utf8')).toBe('original test');
  });

  it('survives invalid tool arguments and keeps going', async () => {
    const url = await fakeLlm((i) => (i === 0 ? toolReply(call('read_file', '{not json')) : textReply('ok')));
    const out = await run(url);
    expect(out.exitCode).toBe(0);
    expect(seen[1]?.body.messages.at(-1)?.content).toContain('not valid JSON');
  });

  it('stops after the step limit', async () => {
    const url = await fakeLlm(() => toolReply(call('list_files', {})));
    const out = await run(url, { maxSteps: 3 });
    expect(seen).toHaveLength(3);
    expect(out.exitCode).toBe(1);
    expect(out.summary).toContain('stopped after 3 steps');
  });

  it('reports a server error without throwing and without leaking the key', async () => {
    const url = await fakeLlm(() => ({ status: 500, json: { error: 'upstream exploded' } }));
    const out = await run(url);
    expect(out.exitCode).toBe(1);
    expect(out.summary).toContain('500');
    expect(out.summary).not.toContain(API_KEY);
  });

  it('times out slow requests', async () => {
    const url = await fakeLlm(() => ({ ...textReply('late'), delayMs: 1500 }));
    const out = await run(url, { requestTimeoutMs: 150 });
    expect(out.timedOut).toBe(true);
    expect(out.exitCode).toBe(1);
  });

  it('respects the overall time budget', async () => {
    const url = await fakeLlm(() => toolReply(call('list_files', {})));
    const out = await run(url, {}, 0);
    expect(out.timedOut).toBe(true);
    expect(seen).toHaveLength(0);
  });

  it('rejects bad configuration', () => {
    expect(() => new OpenAiCompatEngine({ baseUrl: 'http://127.0.0.1:1/v1', apiKey: '' })).toThrow('apiKey');
    expect(() => new OpenAiCompatEngine({ baseUrl: 'ftp://x/v1', apiKey: 'k' })).toThrow('http');
    expect(() => new OpenAiCompatEngine({ baseUrl: 'nope', apiKey: 'k' })).toThrow();
  });
});

describe('trimContext', () => {
  it('shortens the oldest tool outputs first and leaves the prompt alone', () => {
    const m = [
      { role: 'system' as const, content: 'sys' },
      { role: 'user' as const, content: 'prompt'.repeat(10) },
      { role: 'tool' as const, content: 'a'.repeat(100), tool_call_id: '1' },
      { role: 'tool' as const, content: 'b'.repeat(100), tool_call_id: '2' },
    ];
    trimContext(m, 200); // 263 chars before, 186 after the first output is shortened
    expect(m[2]?.content).toBe('[omitted to save space]');
    expect(m[3]?.content).toBe('b'.repeat(100));
    expect(m[1]?.content).toContain('prompt');
  });
});
