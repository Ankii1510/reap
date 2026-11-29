import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RitualView } from '@/components/RitualView';

export const metadata: Metadata = { title: 'Ritual', robots: { index: false } };

function Waiting() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 text-center text-muted" aria-live="polite">
      Opening the ritual…
    </div>
  );
}

/** `params` is runtime data, so it is read inside a Suspense boundary. */
async function Ritual({ params }: { params: PageProps<'/ritual/[id]'>['params'] }) {
  const { id } = await params;
  return <RitualView id={id} />;
}

export default function Page(props: PageProps<'/ritual/[id]'>) {
  return (
    <Suspense fallback={<Waiting />}>
      <Ritual params={props.params} />
    </Suspense>
  );
}
