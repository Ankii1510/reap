import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error The build script is plain JavaScript.
import { ZIPPED } from '../../scripts/build-plugin.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const downloads = join(root, 'web/public/downloads');

function listFiles(dir: string, base: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const full = join(dir, n);
    return statSync(full).isDirectory() ? listFiles(full, base) : [relative(base, full)];
  });
}

describe('downloads on the install page (run "npm run skill:build" when these fail)', () => {
  for (const name of ZIPPED as string[]) {
    it(`${name}-skill.zip holds exactly the ${name} skill, with the folder at the top`, () => {
      const zip = join(downloads, `${name}-skill.zip`);
      const inZip = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' })
        .split('\n')
        .filter((f) => f && !f.endsWith('/'))
        .sort();
      const source = listFiles(join(root, '.kiro/skills', name), join(root, '.kiro/skills')).sort();
      expect(inZip).toEqual(source);
      expect(inZip).toContain(`${name}/SKILL.md`);
      for (const f of source) {
        const packed = execFileSync('unzip', ['-p', zip, f], { maxBuffer: 16 * 1024 * 1024 });
        expect(packed.equals(readFileSync(join(root, '.kiro/skills', f))), f).toBe(true);
      }
    });
  }

  it('reap-mcp.mjs is the plugin bundle', () => {
    expect(readFileSync(join(downloads, 'reap-mcp.mjs')).equals(readFileSync(join(root, 'plugins/reap/bin/reap-mcp.mjs')))).toBe(true);
  });
});
