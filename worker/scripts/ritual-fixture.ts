// Runs the full ritual on the dead-lib fixture with the real Kiro CLI (host mode, uses your kiro-cli login).
// Usage: npx tsx worker/scripts/ritual-fixture.ts
import { createWorkspace, destroyWorkspace } from '../src/autopsy/autopsy';
import { prepareFixture } from '../src/dev/fixture';
import { KiroCliContainerEngine, KiroCliHostEngine } from '../src/engine/kiroCli';
import { runRitual } from '../src/ritual/ritual';
import { runVerification } from '../src/verification/verify';
import { DockerRunner } from '../src/sandbox/docker';

const runner = new DockerRunner();
const key = process.env.KIRO_API_KEY;
const engine = key ? new KiroCliContainerEngine(runner, key) : new KiroCliHostEngine();
const workspace = createWorkspace();
try {
  console.log('engine:', engine.name);
  const fx = await prepareFixture(runner, workspace);
  console.log(`BEFORE: score ${fx.baseline.score.total}, tests ${fx.baseline.tests.passed}/${fx.baseline.tests.total}`);
  const result = await runRitual({
    runner,
    engine,
    repoDir: fx.repoDir,
    info: fx.info,
    baseline: fx.baseline,
    daysSinceLastCommit: 3000, ruleBasedSteps: false,
    emit: (e) => {
      if (e.type === 'log') console.log(`[${e.level}] ${e.message}`);
      else if (e.type === 'iteration') console.log(`-- iteration ${e.n}: ${e.testsPassed} passed, ${e.testsFailed} failed`);
    },
  });
  console.log(`AFTER: score ${result.after.score.total}, tests ${result.after.tests.passed}/${result.after.tests.total}, stopped: ${result.stoppedBecause}`);
  console.log('changed files:', result.changedFiles.join(', '));
  const shown = result.patch.split(/^(?=diff --git )/m).filter((d) => !d.includes('package-lock.json'));
  console.log('--- patch (lockfile hidden) ---\n' + shown.join(''));

  const v = await runVerification({
    runner, workspace, repoDir: fx.repoDir, originCommit: result.originCommit,
    emit: (e) => { if (e.type === 'log') console.log(`[${e.level}] ${e.message}`); },
  });
  console.log('--- verification ---');
  console.log(JSON.stringify({ ...v, functionsSkipped: v.functionsSkipped.length }, null, 2));
} finally {
  destroyWorkspace(workspace);
}
