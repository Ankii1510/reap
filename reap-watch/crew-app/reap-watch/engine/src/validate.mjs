import { existsSync, statSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

const PART = /^[A-Za-z0-9_.-]+$/;

/** True for `owner/name` with safe characters only. */
export function isGithubName(s) {
  if (typeof s !== 'string' || s.includes('..')) return false;
  const parts = s.split('/');
  return parts.length === 2 && parts.every((p) => p.length > 0 && PART.test(p));
}

function isGitDir(p) {
  try {
    return statSync(p).isDirectory() && existsSync(resolve(p, '.git'));
  } catch {
    return false;
  }
}

/**
 * Validate a repository argument.
 * @returns {{ok:true, id:string, kind:'github'|'local', url:string}|{ok:false, error:string}}
 */
export function parseRepo(input) {
  if (typeof input !== 'string' || input.trim() === '') {
    return { ok: false, error: 'repository is empty' };
  }
  if (input.includes('\0') || input.includes('\n')) {
    return { ok: false, error: 'repository contains control characters' };
  }
  if (isGithubName(input)) {
    return { ok: true, id: input, kind: 'github', url: `https://github.com/${input}` };
  }
  // Local path: only if it exists and is a git repository. Never used in a shell string.
  if (!input.startsWith('-') && isGitDir(input)) {
    const abs = realpathSync(resolve(input));
    return { ok: true, id: abs, kind: 'local', url: abs };
  }
  return {
    ok: false,
    error: `"${input.slice(0, 80)}" is not owner/name (letters, digits, _ . - only) and not a local git repository`,
  };
}
