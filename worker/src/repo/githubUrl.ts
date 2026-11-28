export interface GithubRepoRef {
  owner: string;
  repo: string;
  cloneUrl: string;
  webUrl: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * Accepts only public https GitHub repo URLs such as https://github.com/owner/repo
 * (optional `.git`, trailing slash, `www.`). Anything else returns an error string.
 */
export function parseGithubUrl(input: string): { ok: true; ref: GithubRepoRef } | { ok: false; error: string } {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: 'Not a valid URL.' };
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'Use an https:// GitHub URL.' };
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
    return { ok: false, error: 'Only github.com repositories are supported.' };
  }
  if (url.username || url.password || url.search || url.hash || url.port) {
    return { ok: false, error: 'URL must not contain credentials, port, query or fragment.' };
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length !== 2) return { ok: false, error: 'URL must look like https://github.com/owner/repo.' };

  const owner = parts[0] as string;
  const repo = (parts[1] as string).replace(/\.git$/, '');
  if (!OWNER_RE.test(owner)) return { ok: false, error: 'Invalid owner name.' };
  if (!REPO_RE.test(repo) || repo === '.' || repo === '..' || repo.startsWith('-')) {
    return { ok: false, error: 'Invalid repository name.' };
  }
  return {
    ok: true,
    ref: {
      owner,
      repo,
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
      webUrl: `https://github.com/${owner}/${repo}`,
    },
  };
}
