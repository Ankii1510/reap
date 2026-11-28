// Usage: npx tsx worker/scripts/autopsy-cli.ts https://github.com/owner/repo
import { DockerRunner } from '../src/sandbox/docker';
import { AutopsyRejected, createWorkspace, destroyWorkspace, runAutopsy } from '../src/autopsy/autopsy';

const url = process.argv[2];
if (!url) {
  console.error('Give a GitHub URL.');
  process.exit(2);
}

const workspace = createWorkspace();
const started = Date.now();
try {
  const result = await runAutopsy(new DockerRunner(), url, workspace, (e) => {
    if (e.type === 'log') console.log(`[${e.level}] ${e.message}`);
    else if (e.type === 'phase') console.log(`== ${e.phase} ==`);
    else if (e.type === 'score') console.log(`score(${e.when}):`, JSON.stringify(e.value));
  });
  const m = result.measurement;
  console.log('installOk:', m.installOk, '| nodeCompatible:', m.nodeCompatible, '| framework:', m.tests.framework);
  if (m.tests.failed > 0) console.log('--- test output (tail) ---\n' + m.tests.outputTail.slice(-1200));
  console.log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
} catch (err) {
  if (err instanceof AutopsyRejected) console.error('REJECTED:', err.message);
  else throw err;
} finally {
  destroyWorkspace(workspace);
}
