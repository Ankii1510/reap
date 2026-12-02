import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { Atmosphere, Bat, Pumpkin } from '@/components/art';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Reap: find what is dead in a repository and revive it', template: '%s | Reap' },
  description:
    'Paste a GitHub repository. Reap maps its unused files, vulnerable packages, oversized files and old TODOs, patches Node.js APIs that newer versions removed, and can check that a revived library still behaves the same.',
};

export const viewport: Viewport = { themeColor: '#0d0714', colorScheme: 'dark' };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="relative flex min-h-full flex-col">
        <Atmosphere />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-ember focus:px-4 focus:py-2 focus:font-semibold focus:text-ink"
        >
          Skip to content
        </a>
        <header className="border-b border-edge">
          <nav aria-label="Main" className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4">
            <Link href="/" className="flex items-center gap-2.5 font-display text-xl tracking-wide text-text">
              <Pumpkin className="h-8 w-8" />
              Reap
            </Link>
            <div className="flex items-center gap-5 text-sm">
              <Link href="/reap" className="font-semibold text-text hover:text-violet">
                Scan
              </Link>
              <Link href="/install" className="font-semibold text-text hover:text-violet">
                Install
              </Link>
              <span className="hidden text-muted sm:inline">Happy Kiroween · Resurrection</span>
            </div>
          </nav>
        </header>
        <main id="main" className="flex-1">
          {children}
        </main>
        <footer className="border-t border-edge">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 py-6 text-sm text-muted">
            <Bat className="hidden h-5 w-10 shrink-0 sm:block" />
            <p>
              Built with Kiro for Kiroween 2026. Untrusted code only runs in sandboxed containers with no network. Nothing is ever pushed to the original repository.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
