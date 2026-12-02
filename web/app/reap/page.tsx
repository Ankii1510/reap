import type { Metadata } from 'next';
import { Ghost } from '@/components/art';
import { ReapApp } from '@/components/reap/ReapApp';

export const metadata: Metadata = {
  title: 'Reap: map the clutter of a repository',
  description: 'Paste a public GitHub repository. Reap finds unused files, vulnerable dependencies, oversized files and old TODO comments and draws them on a graveyard map.',
};

export default function ReapPage() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:py-16">
      <header className="mx-auto mb-10 flex max-w-3xl flex-col items-center gap-4 text-center">
        <Ghost className="necro-ghost h-12 w-10" />
        <h1 className="necro-flicker font-display text-4xl leading-tight text-text sm:text-5xl">Reap the graveyard.</h1>
        <p className="text-lg text-muted">
          Reap scans a repository (JavaScript, TypeScript, Python, Go, Rust, Ruby, Java and more) for vulnerable packages, files over 400 lines, TODO comments from years ago and, in JavaScript and TypeScript, unused files, then buries them on a map you can click through.
        </p>
      </header>
      <ReapApp />
    </div>
  );
}
