// Shows the correction loop with the real Kiro CLI (host mode, uses your kiro-cli login).
// The ritual step is scripted to make a sneaky mistake that passes the tests. Kiro then gets the
// verification evidence and has to undo it.
// Usage: npx tsx worker/scripts/correction-demo.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createWorkspace, destroyWorkspace } from '../src/autopsy/autopsy';
import { prepareFixture } from '../src/dev/fixture';
import { KiroCliHostEngine } from '../src/engine/kiroCli';
import type { ModelEngine } from '../src/engine/types';
import { runRitual } from '../src/ritual/ritual';
import { DockerRunner } from '../src/sandbox/docker';
import { verifyAndCorrect } from '../src/verification/correct';

const runner = new DockerRunner();
const kiro = new KiroCliHostEngine();

const sneakyRitual: ModelEngine = {
  name: 'scripted (sneaky)',
  async fix(input) {
    const file = join(input.workdir, 'index.js');
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace(/util\.isArray\(/g, 'Array.isArray(')
        .replace(/util\.isString\(([^)]*)\)/g, "(typeof $1 === 'string')")
        .replace('util.isNumber(b) ? b : 0', "typeof b === 'number' && b >= 0 ? b : 0"),
    );
    return { summary: 'Replaced removed util helpers.', timedOut: false, exitCode: 0 };
  },
};

const workspace = createWorkspace();
try {
  const fx = await prepareFixture(runner, workspace);
  const ritual = await runRitual({
    runner, engine: sneakyRitual, repoDir: fx.repoDir, info: fx.info, baseline: fx.baseline,
    daysSinceLastCommit: 3000, ruleBasedSteps: false, emit: () => {},
  });
  console.log(`After the ritual: tests ${ritual.after.tests.passed}/${ritual.after.tests.total}, score ${ritual.after.score.total}`);

  const out = await verifyAndCorrect({
    runner, engine: kiro, workspace, repoDir: fx.repoDir, info: fx.info, originCommit: ritual.originCommit,
    measurement: ritual.after, daysSinceLastCommit: 3000, ruleBasedSteps: false,
    emit: (e) => {
      if (e.type === 'log') console.log(`[${e.level}] ${e.message}`);
      else if (e.type === 'verification') console.log(`   verification: ${e.result.status}, ${e.result.mismatchCount} differences`);
    },
  });
  console.log('rounds:', JSON.stringify(out.rounds));
  console.log(`FINAL: ${out.verification.status}. ${out.verification.reasons.join(' ')}`);
  console.log(`tests ${out.measurement.tests.passed}/${out.measurement.tests.total}, score ${out.measurement.score.total}`);
  const shown = out.patch.split(/^(?=diff --git )/m).filter((d) => !d.includes('package-lock.json'));
  console.log('--- final patch (lockfile hidden) ---\n' + shown.join(''));
} finally {
  destroyWorkspace(workspace);
}
