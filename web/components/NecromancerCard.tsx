import { connection } from 'next/server';
import { workerConfigured } from '@/lib/worker';
import { Pumpkin } from './art';
import { StartForm } from './StartForm';

/** The Necromancer half of the home page. It shows the form only where a worker with Docker is connected. */
export async function NecromancerCard() {
  await connection();
  const live = workerConfigured();
  return (
    <div className="necro-pop flex flex-col gap-4 rounded-3xl border-2 border-edge bg-surface p-6 text-center transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-ember sm:p-8">
      <Pumpkin className="necro-glow mx-auto h-10 w-10" />
      <h2 className="font-display text-2xl text-text">Necromancer</h2>
      <p className="text-muted">Repairs an abandoned npm library for modern Node.js, then runs its tests and the old and new code side by side to check that nothing changed.</p>
      {live ? (
        <div className="mt-2 flex justify-center">
          <StartForm />
        </div>
      ) : (
        <div className="space-y-3 text-left text-sm leading-relaxed text-text">
          <p>
            Checking needs to run the library, so it needs a machine with Docker or your own computer. This site does not run other people&apos;s code. You can run Necromancer yourself, with any coding agent:
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-muted">
            <li>
              Copy the <code className="font-mono text-text">necromancer</code> skill folder into the library&apos;s project.
            </li>
            <li>Ask your agent: &quot;Use the necromancer skill to revive this library.&quot;</li>
            <li>
              It prints <code className="font-mono text-text">VERIFIED</code>, <code className="font-mono text-text">UNSAFE</code> or <code className="font-mono text-text">INCONCLUSIVE</code>, and writes a report.
            </li>
          </ol>
          <p className="text-muted">It needs no API key. For a quick patch without running anything, use Revive in Reap.</p>
        </div>
      )}
    </div>
  );
}
