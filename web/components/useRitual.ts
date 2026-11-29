'use client';

import { useEffect, useReducer, useState } from 'react';
import type { RitualEvent } from '@necromancer/shared';
import { initialState, ritualReducer } from '@/lib/ritualState';

/**
 * Follows one ritual. The stream replays from the start, so a reloaded page shows the whole ritual.
 * The browser reconnects by itself and sends the id of the last event it saw.
 */
export function useRitual(id: string) {
  const [state, dispatch] = useReducer(ritualReducer, initialState);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const source = new EventSource(`/api/rituals/${id}/events`);
    source.onmessage = (m: MessageEvent<string>) => {
      let event: RitualEvent;
      try {
        event = JSON.parse(m.data) as RitualEvent;
      } catch {
        return;
      }
      dispatch({ type: 'event', index: Number(m.lastEventId), event });
      if (event.type === 'done' || event.type === 'error') source.close();
    };
    source.onerror = () => {
      // While the browser is reconnecting there is nothing to report. Closed means it gave up.
      if (source.readyState !== EventSource.CLOSED) return;
      // The stream was refused. Ask whether the worker still knows the ritual, to give the right reason.
      fetch(`/api/rituals/${id}`)
        .then((r) => dispatch({ type: r.status === 404 ? 'gone' : 'connection-lost' }))
        .catch(() => dispatch({ type: 'connection-lost' }));
    };
    return () => source.close();
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/rituals/${id}`, { signal: controller.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ url?: unknown }>) : null))
      .then((s) => {
        if (s && typeof s.url === 'string') setUrl(s.url);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id]);

  return { state, url };
}
