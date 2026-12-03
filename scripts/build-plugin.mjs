#!/usr/bin/env node
// Builds plugins/reap: copies the four skills from .kiro/skills and bundles the MCP server into one file,
// so the plugin folder works on its own, with only Node.js 18 or newer installed.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN = join(ROOT, 'plugins/reap');
export const SKILLS = ['reap', 'reap-verify', 'modernize-node-apis', 'reap-watch'];
/** Skills offered as a ZIP for apps that take an upload (the Claude app). */
export const ZIPPED = ['reap', 'reap-verify'];
export const DOWNLOADS = join(ROOT, 'web/public/downloads');

/** esbuild options for the MCP server bundle. The test uses the same options to check that the shipped file is fresh. */
export function mcpBundleOptions(write) {
  return {
    absWorkingDir: ROOT,
    entryPoints: ['reap/src/mcp.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node18',
    banner: { js: "#!/usr/bin/env node\nimport { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
    outfile: 'plugins/reap/bin/reap-mcp.mjs',
    write,
    logLevel: 'warning',
  };
}

/** Files for the website's install page: one ZIP per skill (the folder is the top level of the ZIP) and the single-file MCP server. */
export function buildDownloads() {
  mkdirSync(DOWNLOADS, { recursive: true });
  for (const name of ZIPPED) {
    const out = join(DOWNLOADS, `${name}-skill.zip`);
    rmSync(out, { force: true });
    execFileSync('zip', ['-r', '-q', '-X', out, name, '-x', '*.DS_Store'], { cwd: join(ROOT, '.kiro/skills') });
  }
  copyFileSync(join(PLUGIN, 'bin/reap-mcp.mjs'), join(DOWNLOADS, 'reap-mcp.mjs'));
}

export async function buildPlugin() {
  mkdirSync(join(PLUGIN, 'skills'), { recursive: true });
  for (const name of SKILLS) {
    const from = join(ROOT, '.kiro/skills', name);
    if (!existsSync(from)) throw new Error(`Skill ${name} is missing at ${from}`);
    rmSync(join(PLUGIN, 'skills', name), { recursive: true, force: true });
    cpSync(from, join(PLUGIN, 'skills', name), { recursive: true });
  }
  // A skill folder that no longer exists in .kiro/skills must not linger in the plugin.
  for (const name of readdirSync(join(PLUGIN, 'skills'))) if (!SKILLS.includes(name)) rmSync(join(PLUGIN, 'skills', name), { recursive: true, force: true });
  await build(mcpBundleOptions(true));
  buildDownloads();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  buildPlugin().then(
    () => console.log('plugins/reap is up to date'),
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    },
  );
}
