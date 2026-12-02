import Link from 'next/link';
import { connection } from 'next/server';
import { workerConfigured } from '@/lib/worker';
import { Pumpkin } from './art';
import { CopyBlock } from './CopyBlock';
import { StartForm } from './StartForm';

/** The Verify half of the home page. It shows the form only where a worker with Docker is connected. */
export async function VerifyCard() {
  await connection();
  const live = workerConfigured();
  return (
    <div className="necro-pop flex flex-col gap-4 rounded-3xl border-2 border-edge bg-surface p-6 text-center transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-ember sm:p-8">
      <Pumpkin className="necro-glow mx-auto h-10 w-10" />
      <h2 className="font-display text-2xl text-text">Verify</h2>
      <p className="text-muted">Revives an abandoned npm library for modern Node.js, then runs its tests and the old and new code side by side to check that nothing changed.</p>
      {live ? (
        <div className="mt-2 flex justify-center">
          <StartForm />
        </div>
      ) : (
        <div className="space-y-3 text-left text-sm leading-relaxed text-text">
          <p>
            Checking means running the library&apos;s own tests, so it needs a machine with Docker or your own computer. This site does not run other people&apos;s code. Run Verify yourself, with a coding agent that can run commands (Kiro, Claude Code, the Codex app and others):
          </p>
          <ol className="list-decimal space-y-3 pl-5 text-muted">
            <li>
              Open the library&apos;s folder in your agent. It needs a <code className="font-mono text-text">package.json</code> with a test script.
            </li>
            <li>
              Get the skill. In a terminal, in that folder:
              <CopyBlock text="npx skills add Ankii1510/reap --skill reap-verify --agent kiro-cli -y" label="Install command for the Verify skill" />
              <span className="mt-2 block">
                Other agents: leave out <code className="font-mono text-text">--agent kiro-cli</code> and pick yours from the list. Or{' '}
                <a className="text-violet underline" href="/downloads/reap-verify-skill.zip" download>
                  download the ZIP
                </a>{' '}
                and unzip it into your agent&apos;s skills folder (for Kiro, <code className="font-mono text-text">.kiro/skills/</code>). The files are also in the{' '}
                <a className="text-violet underline" href="https://github.com/Ankii1510/reap/tree/main/.kiro/skills/reap-verify">
                  repository
                </a>
                .
              </span>
            </li>
            <li>
              Ask your agent: &quot;Use the reap-verify skill to revive this library.&quot;
            </li>
            <li>
              It prints <code className="font-mono text-text">VERIFIED</code>, <code className="font-mono text-text">UNSAFE</code> or <code className="font-mono text-text">INCONCLUSIVE</code>, and writes a report.
            </li>
          </ol>
          <p className="text-muted">
            To see a finished run without installing anything,{' '}
            <a className="text-violet underline" href="https://github.com/Ankii1510/reap/actions/runs/46922496615">
              open this public GitHub Actions run
            </a>{' '}
            of simple-node-logger (a library last released in 2021). Its report is at the bottom of that page.
          </p>
          <p className="text-muted">
            It needs no API key. It runs the library&apos;s code on your computer without a sandbox, so use it on code you would run anyway. More apps and steps are on the{' '}
            <Link href="/install" className="text-violet underline">
              Install page
            </Link>
            . For a quick patch without running anything, use Revive in Scan.
          </p>
        </div>
      )}
    </div>
  );
}
