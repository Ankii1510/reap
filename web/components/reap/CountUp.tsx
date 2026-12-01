'use client';

import { useEffect, useState } from 'react';

/** A number that counts up from zero when it appears. With reduced motion it shows the final number at once. */
export function CountUp({ to, ms = 900 }: { to: number; ms?: number }) {
  const [value, setValue] = useState<number | null>(null);
  useEffect(() => {
    if (to === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      setValue(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, ms]);
  return <span aria-label={String(to)}>{value ?? to}</span>;
}
