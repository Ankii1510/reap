import Link from 'next/link';
import { Suspense } from 'react';
import { CauldronIcon, EyeIcon, Ghost, Pumpkin, ScrollIcon, SkullIcon } from '@/components/art';
import { VerifyCard } from '@/components/VerifyCard';
import { WatchCard } from '@/components/WatchCard';
import { KindIcon } from '@/components/reap/icons';
import { KIND_LABEL, KIND_ORDER } from '@/src/analyzer';

const STEP_ICONS = [SkullIcon, CauldronIcon, EyeIcon, ScrollIcon] as const;

const STEPS = [
  { n: '1', title: 'Autopsy', text: 'The library is cloned and tested in a sandbox with no network. Tests, known vulnerabilities and outdated packages are measured, and a vitality score is computed.' },
  { n: '2', title: 'Ritual', text: 'Dependencies are updated. Node.js APIs that newer versions removed are rewritten by a parser. A model is asked only for what is left, and it can never edit a test.' },
  { n: '3', title: 'Verification', text: 'The revived package runs next to the original on the same generated inputs. Any difference in result is listed with the input that caused it.' },
  { n: '4', title: 'Report', text: 'A report with every number from a measurement, and a patch you can read before you use it.' },
] as const;

const PROMISES = [
  { title: 'Rules before models', text: 'A removed call such as util.isString is rewritten by a parser and checked against real Node 22. No guessing.' },
  { title: 'Tests are never touched', text: 'A patch that edits a test file is thrown away. Green tests have to mean something.' },
  { title: 'Proof, or a clear no', text: 'The verdict is verified, unsafe or inconclusive. The seed and the inputs are shown, so anyone can repeat it.' },
] as const;

export default function Home() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4">
      <section className="flex flex-col items-center gap-6 pt-16 text-center sm:pt-24">
        <p className="flex items-center gap-3 text-sm tracking-[0.3em] text-ember">
          <Pumpkin className="h-6 w-6" />
          RESURRECTION
          <Pumpkin className="h-6 w-6" />
        </p>
        <h1 className="necro-flicker max-w-3xl text-balance font-display text-4xl leading-tight text-text sm:text-6xl">Raise the dead. Reap the rest.</h1>
        <p className="max-w-2xl text-lg text-muted">Reap finds what is dead in a repository, revives what is worth keeping, checks the result, and keeps watching.</p>
      </section>

      <section aria-label="Choose a tool" className="grid gap-6 py-10 lg:grid-cols-2">
        <div className="necro-pop flex flex-col gap-4 rounded-3xl border-2 border-edge bg-surface p-6 text-center transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-ember sm:p-8">
          <Ghost className="necro-ghost mx-auto h-10 w-8" />
          <h2 className="font-display text-2xl text-text">Scan and Revive</h2>
          <p className="text-muted">
            Paste any public GitHub repository (JavaScript, TypeScript, Python, Go, Rust, Ruby, Java and more). Reap finds vulnerable packages, oversized files and old TODO comments, and unused files in JavaScript and TypeScript, draws them on a graveyard map, and can revive removed Node.js APIs with a patch.
          </p>
          <ul aria-label="What Scan finds" className="grid grid-cols-2 gap-3 text-left">
            {KIND_ORDER.map((kind) => (
              <li key={kind} className="flex items-center gap-3 rounded-xl border border-edge bg-bg/50 p-3">
                <KindIcon kind={kind} className="h-10 w-9 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-text">{KIND_LABEL[kind].plural}</span>
                  <span className="block text-xs leading-snug text-muted">{KIND_LABEL[kind].what}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">Runs in your browser. No server and no key.</p>
          <div className="mt-auto flex justify-center pt-2">
            <Link href="/reap" className="rounded-xl bg-ember px-6 py-3 font-semibold text-ink hover:brightness-110">
              Scan a repository
            </Link>
          </div>
        </div>
        <Suspense fallback={<div className="rounded-3xl border-2 border-edge bg-surface p-8 text-center text-muted">Loading…</div>}>
          <VerifyCard />
        </Suspense>
      </section>

      <div className="pb-4">
        <WatchCard />
      </div>

      <section aria-labelledby="how-title" className="py-10">
        <h2 id="how-title" className="mb-6 font-display text-2xl text-text">
          How Verify works
        </h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => {
            const Icon = STEP_ICONS[i] ?? SkullIcon;
            return (
            <li key={s.n} className="necro-pop rounded-2xl border border-edge bg-surface p-5 transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-ember" style={{ '--i': i } as React.CSSProperties}>
              <div className="flex items-center justify-between">
                <span aria-hidden className="font-display text-3xl text-ember">{s.n}</span>
                <Icon className="h-9 w-9 text-violet" />
              </div>
              <h3 className="mt-2 font-display text-lg text-text">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.text}</p>
            </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="trust-title" className="py-10">
        <h2 id="trust-title" className="mb-6 font-display text-2xl text-text">
          Why you can trust the result
        </h2>
        <ul className="grid gap-4 md:grid-cols-3">
          {PROMISES.map((p) => (
            <li key={p.title} className="necro-pop rounded-2xl border border-edge bg-surface2 p-5" style={{ '--i': PROMISES.indexOf(p) } as React.CSSProperties}>
              <h3 className="font-display text-lg text-alive">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text">{p.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="limits-title" className="py-10 pb-16">
        <h2 id="limits-title" className="mb-3 font-display text-2xl text-text">
          What it cannot do
        </h2>
        <p className="max-w-3xl text-sm leading-relaxed text-muted">
          Only public npm packages that have a real test script. Verification calls exported functions with up to three arguments, so classes, callbacks, streams and stateful behavior are not
          exercised. A passing check is evidence, not a proof, so read the patch before you use it.
        </p>
      </section>
    </div>
  );
}
