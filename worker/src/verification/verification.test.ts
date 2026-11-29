import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { RitualEvent } from '@necromancer/shared';
import { createWorkspace, destroyWorkspace } from '../autopsy/autopsy';
import { prepareFixture } from '../dev/fixture';
import type { FixInput, FixOutput, ModelEngine } from '../engine/types';
import { runRitual } from '../ritual/ritual';
import { DockerRunner } from '../sandbox/docker';
import { buildDockerArgs } from '../sandbox/docker';
import { compareFunction, type Call, type FnProbe } from './compare';
import { diffExports, type ExportInfo } from './exports';
import { anyValue, describeTagged, generateInputs } from './inputs';
import { listExports, prepareProbeDir, runFunctions, writeInputs } from './probe';
import { decideVerdict } from './verdict';
import { planFunctions, runVerification } from './verify';

// ---------- pure functions ----------

const exportArb = fc.record({
  name: fc.stringMatching(/^[a-z]{1,6}$/),
  kind: fc.constantFrom('function', 'class', 'object', 'value' as const),
  arity: fc.integer({ min: 0, max: 5 }),
});
const exportList = fc.uniqueArray(exportArb, { selector: (e) => e.name, maxLength: 8 }) as fc.Arbitrary<ExportInfo[]>;

describe('diffExports', () => {
  it('finds no difference between a list and itself', () => {
    fc.assert(
      fc.property(exportList, (a) => {
        expect(diffExports(a, a)).toEqual({ removed: [], added: [], changedArity: [], changedKind: [] });
      }),
    );
  });

  it('swapping the arguments swaps removed and added', () => {
    fc.assert(
      fc.property(exportList, exportList, (a, b) => {
        const ab = diffExports(a, b);
        const ba = diffExports(b, a);
        expect(ab.removed).toEqual(ba.added);
        expect(ab.added).toEqual(ba.removed);
      }),
    );
  });

  it('reports removals, additions, arity and kind changes', () => {
    const before: ExportInfo[] = [
      { name: 'a', kind: 'function', arity: 1 },
      { name: 'b', kind: 'function', arity: 2 },
      { name: 'c', kind: 'function', arity: 0 },
      { name: 'd', kind: 'function', arity: 0 },
    ];
    const after: ExportInfo[] = [
      { name: 'a', kind: 'function', arity: 1 },
      { name: 'b', kind: 'function', arity: 3 },
      { name: 'c', kind: 'class', arity: 0 },
      { name: 'e', kind: 'value', arity: 0 },
    ];
    expect(diffExports(before, after)).toEqual({
      removed: ['d'],
      added: ['e'],
      changedArity: [{ name: 'b', before: 2, after: 3 }],
      changedKind: [{ name: 'c', before: 'function', after: 'class' }],
    });
  });
});

describe('generateInputs', () => {
  it('is reproducible for the same seed and differs for another', () => {
    expect(generateInputs(2, 42, 30)).toEqual(generateInputs(2, 42, 30));
    expect(generateInputs(2, 42, 30)).not.toEqual(generateInputs(2, 43, 30));
  });

  it('gives argument lists of the right length', () => {
    for (const [arity, len] of [[0, 1], [1, 1], [2, 2], [3, 3], [9, 3]] as const) {
      for (const args of generateInputs(arity, 7, 20)) expect(args).toHaveLength(len);
    }
  });

  it('only produces values that survive JSON, so the harness gets exactly what we meant', () => {
    fc.assert(fc.property(anyValue, (v) => { expect(JSON.parse(JSON.stringify(v))).toEqual(v); }));
  });

  it('describes values readably', () => {
    expect(describeTagged([1, { $: 'nan' }, { $: 'undef' }, 'x', { a: null }])).toBe('[1, NaN, undefined, "x", {"a": null}]');
  });
});

describe('planFunctions', () => {
  const e = (name: string, kind: ExportInfo['kind'], arity = 1): ExportInfo => ({ name, kind, arity });
  it('tests plain functions only, skips classes and wide functions, and honors the limit', () => {
    const base = [e('f', 'function'), e('K', 'class'), e('wide', 'function', 5), e('gone', 'function'), e('v', 'value'), e('g', 'function'), e('h', 'function')];
    const now = [e('f', 'function'), e('K', 'class'), e('wide', 'function', 5), e('v', 'value'), e('g', 'function'), e('h', 'function')];
    const plan = planFunctions(base, now, 1, 5, 2);
    expect(Object.keys(plan.inputs)).toEqual(['f', 'g']);
    expect(plan.skipped).toEqual([
      { name: 'K', reason: 'class' },
      { name: 'h', reason: 'function limit reached' },
      { name: 'wide', reason: 'takes more than 3 arguments' },
    ]);
  });
});

describe('compareFunction', () => {
  const inputs = [[1], [2], [3]] as const;
  const mk = (...es: [string, string?][]): FnProbe => ({ calls: es.map(([e, msg]): Call => (msg ? { e, msg } : { e })) });
  const run = (b: FnProbe | undefined, a: FnProbe | undefined) => compareFunction('f', inputs.map((x) => [...x]), b, a);

  it('counts equal results as matches', () => {
    expect(run(mk(['1'], ['2'], ['3']), mk(['1'], ['2'], ['3']))).toMatchObject({ matched: 3, mismatchCount: 0, brokenCount: 0 });
  });

  it('flags a different result as a mismatch with readable evidence', () => {
    const r = run(mk(['1'], ['2'], ['3']), mk(['1'], ['9'], ['3']));
    expect(r).toMatchObject({ matched: 2, mismatchCount: 1 });
    expect(r.mismatches[0]).toEqual({ name: 'f', input: '2', before: '2', after: '9' });
  });

  it('treats two identical errors as equal', () => {
    const r = run(mk(['THROW:TypeError', 'expected a string'], ['2'], ['3']), mk(['THROW:TypeError', 'expected a string'], ['2'], ['3']));
    expect(r.mismatchCount).toBe(0);
  });

  it('flags a changed error message, because lost input validation looks exactly like this', () => {
    const r = run(
      mk(['THROW:TypeError', 'expected a string'], ['2'], ['3']),
      mk(['THROW:TypeError', 's.replace is not a function'], ['2'], ['3']),
    );
    expect(r.mismatchCount).toBe(1);
    expect(r.mismatches[0]?.before).toContain('expected a string');
    expect(r.mismatches[0]?.after).toContain('s.replace is not a function');
  });

  it('flags a new error where the original returned a value', () => {
    expect(run(mk(['1'], ['2'], ['3']), mk(['1'], ['THROW:Error', 'x'], ['3'])).mismatchCount).toBe(1);
  });

  it('reports "is not a function" in the original as broken in the baseline, not as a mismatch', () => {
    const r = run(mk(['THROW:TypeError', 'util.isString is not a function'], ['2'], ['3']), mk(['x'], ['2'], ['3']));
    expect(r).toMatchObject({ matched: 2, mismatchCount: 0, brokenCount: 1 });
  });

  it('still flags it when the revived code also throws a different kind of failure', () => {
    const r = run(mk(['THROW:TypeError', 'x is not a function'], ['2'], ['3']), mk(['THROW:RangeError', 'y'], ['2'], ['3']));
    expect(r.mismatchCount).toBe(1);
  });

  it('skips non-deterministic functions and functions neither version could run', () => {
    expect(run({ nondeterministic: true }, mk(['1'], ['2'], ['3'])).skipped).toBe('non-deterministic');
    expect(run({ failed: 'timeout' }, { failed: 'timeout' }).skipped).toContain('either version');
  });

  it('flags a function that stopped working and credits one that started working', () => {
    expect(run(mk(['1'], ['2'], ['3']), { failed: 'timeout' }).mismatchCount).toBe(1);
    expect(run({ failed: 'timeout' }, mk(['1'], ['2'], ['3'])).brokenCount).toBe(1);
  });

  it('never reports a difference between identical results', () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { minLength: 3, maxLength: 3 }), (es) => {
        const p = mk(...(es.map((e) => [e]) as [string][]));
        const r = run(p, p);
        expect(r.mismatchCount + r.brokenCount).toBe(0);
        expect(r.matched).toBe(3);
      }),
    );
  });
});

describe('decideVerdict', () => {
  const ok = { baselineLoaded: true, revivedLoaded: true, removed: [], changedKind: [], mismatchCount: 0, propertiesChecked: 50, propertiesMatched: 50, brokenCount: 0, baselineLabel: 'Node 22', revivedLabel: 'Node 22' };

  it('verifies only with evidence and nothing wrong', () => {
    expect(decideVerdict(ok).status).toBe('verified');
  });
  it('is unsafe when an export is removed, changes type, or a result differs', () => {
    expect(decideVerdict({ ...ok, removed: ['x'] }).status).toBe('unsafe');
    expect(decideVerdict({ ...ok, changedKind: [{ name: 'x', before: 'function', after: 'value' }] }).status).toBe('unsafe');
    expect(decideVerdict({ ...ok, mismatchCount: 1, propertiesChecked: 50, propertiesMatched: 49 }).status).toBe('unsafe');
  });
  it('is unsafe when the revived package no longer loads', () => {
    expect(decideVerdict({ ...ok, revivedLoaded: false }).status).toBe('unsafe');
  });
  it('is inconclusive when there is no baseline or nothing was compared', () => {
    expect(decideVerdict({ ...ok, baselineLoaded: false }).status).toBe('inconclusive');
    expect(decideVerdict({ ...ok, propertiesChecked: 0, propertiesMatched: 0 }).status).toBe('inconclusive');
    expect(decideVerdict({ ...ok, propertiesChecked: 0, propertiesMatched: 0, brokenCount: 9 }).reasons[0]).toContain('removed runtime APIs');
  });
  it('mentions calls it could not check but still verifies', () => {
    const v = decideVerdict({ ...ok, brokenCount: 4 });
    expect(v.status).toBe('verified');
    expect(v.reasons.join(' ')).toContain('4 more calls');
  });
  it('says which runtimes were used, and warns about error-message noise when they differ', () => {
    expect(decideVerdict(ok).reasons[0]).toContain('both run on Node 22');
    expect(decideVerdict({ ...ok, revivedLabel: 'Node 24' }).reasons[0]).toContain('original on Node 22, revived on Node 24');
    const unsafe = decideVerdict({ ...ok, revivedLabel: 'Node 24', mismatchCount: 1 });
    expect(unsafe.reasons.join(' ')).toContain('different Node versions');
    expect(decideVerdict({ ...ok, mismatchCount: 1 }).reasons.join(' ')).not.toContain('different Node versions');
  });
  it('is never verified when anything is wrong (property)', () => {
    fc.assert(
      fc.property(fc.nat(5), fc.nat(5), fc.boolean(), (removed, mism, loaded) => {
        const v = decideVerdict({ ...ok, removed: Array(removed).fill('x'), mismatchCount: mism, revivedLoaded: loaded });
        if (removed > 0 || mism > 0 || !loaded) expect(v.status).not.toBe('verified');
      }),
    );
  });
});

describe('docker mounts', () => {
  const spec = { image: 'necromancer-node:latest', cmd: ['node'], workdir: '/tmp/w', network: 'none' as const, timeoutMs: 1000 };
  it('mounts the workdir read-only and extra mounts read-only by default', () => {
    const a = buildDockerArgs({ ...spec, readOnlyWorkdir: true, mounts: [{ host: '/tmp/p', container: '/probe' }] }, 'n').join(' ');
    expect(a).toContain('-v /tmp/w:/work:ro');
    expect(a).toContain('-v /tmp/p:/probe:ro');
  });
  it('rejects unsafe mount paths', () => {
    expect(() => buildDockerArgs({ ...spec, mounts: [{ host: '/tmp/p', container: '/etc' }] }, 'n')).toThrow();
    expect(() => buildDockerArgs({ ...spec, mounts: [{ host: 'rel', container: '/probe' }] }, 'n')).toThrow();
    expect(() => buildDockerArgs({ ...spec, mounts: [{ host: '/tmp/a:/etc', container: '/probe' }] }, 'n')).toThrow();
  });
});

// ---------- real containers ----------
// Run with: RUN_DOCKER_TESTS=1 npm test   (needs `npm run docker:build` once)

describe.runIf(process.env.RUN_DOCKER_TESTS === '1')('harness in a real container (integration)', () => {
  const runner = new DockerRunner();
  const root = mkdtempSync(join(tmpdir(), 'necro-harness-'));
  chmodSync(root, 0o777);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const pkg = join(root, 'pkg');
  mkdirSync(pkg);
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'probe-target', main: 'index.js' }));
  writeFileSync(
    join(pkg, 'index.js'),
    `exports.add = function (a, b) { return a + b; };
exports.rand = function () { return Math.random(); };
exports.hang = function (x) { while (true) {} };
exports.quit = function (x) { process.exit(0); };
exports.asyncDouble = async function (x) { return typeof x === 'number' ? x * 2 : x; };
exports.thrower = function (x) { throw new TypeError('nope'); };
exports.writer = function (x) { require('fs').writeFileSync('/work/x.txt', '1'); return 1; };
exports.Klass = class Klass {};
exports.VERSION = '1.0.0';
exports.nested = { a: 1 };
`,
  );
  const probe = join(root, 'probe');
  prepareProbeDir(probe);
  const image = 'necromancer-node:latest';

  it('lists exports with kind and arity', async () => {
    const r = await listExports(runner, image, pkg, probe);
    expect(r.loaded).toBe(true);
    const by = Object.fromEntries(r.exports.map((e) => [e.name, e]));
    expect(by.add).toEqual({ name: 'add', kind: 'function', arity: 2 });
    expect(by.Klass?.kind).toBe('class');
    expect(by.VERSION?.kind).toBe('value');
    expect(by.nested?.kind).toBe('object');
  }, 120_000);

  it('reports a package that throws on load', async () => {
    const bad = join(root, 'bad');
    mkdirSync(bad);
    writeFileSync(join(bad, 'index.js'), "throw new Error('boom at load');");
    const r = await listExports(runner, image, bad, probe);
    expect(r.loaded).toBe(false);
    expect(r.error).toContain('boom at load');
  }, 120_000);

  it('runs functions safely: values, async, throws, nondeterminism, hangs, exits and read-only files', async () => {
    writeInputs(
      probe,
      {
        add: [[1, 2], [{ $: 'nan' }, 1], [{ $: '-0' }, { $: '-0' }]],
        rand: [[1], [2]],
        hang: [[1]],
        quit: [[1]],
        asyncDouble: [[4], ['s']],
        thrower: [[1]],
        writer: [[1]],
      },
      1500,
    );
    const r = await runFunctions(runner, image, pkg, probe);
    expect(r.add?.calls?.map((c) => c.e)).toEqual(['3', 'NaN', '-0']);
    expect(r.rand?.nondeterministic).toBe(true);
    expect(r.hang?.failed).toBe('timeout');
    expect(r.quit?.failed).toBe('worker-exited');
    expect(r.asyncDouble?.calls?.map((c) => c.e)).toEqual(['P:8', 'P:"s"']);
    expect(r.thrower?.calls?.[0]).toEqual({ e: 'THROW:TypeError', msg: 'nope' });
    expect(r.writer?.calls?.[0]?.e).toBe('THROW:Error'); // the package directory is read-only
  }, 120_000);
});

describe.runIf(process.env.RUN_DOCKER_TESTS === '1')('runVerification on the dead-lib fixture (integration)', () => {
  const runner = new DockerRunner();
  const workspaces: string[] = [];
  afterAll(() => workspaces.forEach(destroyWorkspace));

  const engineWith = (name: string, rewrite: (src: string) => string): ModelEngine => ({
    name,
    async fix(input: FixInput): Promise<FixOutput> {
      const file = join(input.workdir, 'index.js');
      writeFileSync(file, rewrite(readFileSync(file, 'utf8')));
      return { summary: name, timedOut: false, exitCode: 0 };
    },
  });
  const good = engineWith('good', (s) =>
    s
      .replace(/util\.isArray\(/g, 'Array.isArray(')
      .replace(/util\.isString\(([^)]*)\)/g, "(typeof $1 === 'string')")
      .replace(/util\.isNumber\(([^)]*)\)/g, "(typeof $1 === 'number')"),
  );
  // Tests still pass, but sum() now drops negative numbers.
  const sneaky = engineWith('sneaky', (s) =>
    s
      .replace(/util\.isArray\(/g, 'Array.isArray(')
      .replace(/util\.isString\(([^)]*)\)/g, "(typeof $1 === 'string')")
      .replace('util.isNumber(b) ? b : 0', "typeof b === 'number' && b >= 0 ? b : 0"),
  );

  // A real mistake Kiro made once: `!typeof s === 'string'` never throws. The test suite still passes,
  // because the next line throws a TypeError for numbers anyway.
  const precedenceBug = engineWith('precedence-bug', (s) =>
    s
      .replace(/util\.isArray\(/g, 'Array.isArray(')
      .replace(/util\.isString\(([^)]*)\)/g, "!typeof $1 === 'string'")
      .replace(/util\.isNumber\(([^)]*)\)/g, "(typeof $1 === 'number')")
      .replace("if (!!typeof s === 'string')", "if (!typeof s === 'string')"),
  );

  async function reviveAndVerify(engine: ModelEngine) {
    const ws = createWorkspace();
    workspaces.push(ws);
    const fx = await prepareFixture(runner, ws);
    const ritual = await runRitual({
      runner, engine, repoDir: fx.repoDir, info: fx.info, baseline: fx.baseline,
      daysSinceLastCommit: 3000, ruleBasedSteps: false, emit: () => {},
    });
    expect(ritual.after.tests.failed).toBe(0);
    const events: RitualEvent[] = [];
    const result = await runVerification({
      runner, workspace: ws, repoDir: fx.repoDir, originCommit: ritual.originCommit, emit: (e) => events.push(e), seed: 12345,
    });
    expect(events.some((e) => e.type === 'verification')).toBe(true);
    return result;
  }

  it('verifies a faithful repair, using the newest Node where the original still works', async () => {
    const r = await reviveAndVerify(good);
    expect(r.status).toBe('verified');
    expect(r.safe).toBe(true);
    expect(r.baseline).toBe('Node 22');
    expect(r.revivedRuntime).toBe('Node 22');
    expect(r.mismatchCount).toBe(0);
    expect(r.removedExports).toEqual([]);
    expect(r.functionsCompared).toBe(3);
    expect(r.propertiesChecked).toBeGreaterThan(300);
    expect(r.seed).toBe(12345);
  }, 900_000);

  it('catches lost input validation that the test suite does not notice', async () => {
    const r = await reviveAndVerify(precedenceBug);
    expect(r.status).toBe('unsafe');
    const hit = r.mismatches.find((m) => m.name === 'titleCase');
    expect(hit?.before).toContain('expected a string');
  }, 900_000);

  it('catches a repair that passes the tests but changes behavior', async () => {
    const r = await reviveAndVerify(sneaky);
    expect(r.status).toBe('unsafe');
    expect(r.safe).toBe(false);
    expect(r.mismatchCount).toBeGreaterThan(0);
    expect(r.mismatches.some((m) => m.name === 'sum')).toBe(true);
    expect(r.reasons.join(' ')).toContain('different result');
  }, 900_000);
});
