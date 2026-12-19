'use client';

import { useEffect, useState } from 'react';
import { runLightClient, type LightClientState } from './client';

const IDLE: LightClientState = {
  status: 'idle', peersTried: [], peersOk: [], fetched: 0, verified: 0, dropped: [],
};

/** Runs the light client once per page load. Memory-only: a refresh
 *  re-fetches and re-verifies from scratch. */
export function useLightClient(): LightClientState {
  const [state, setState] = useState<LightClientState>({ ...IDLE, status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    runLightClient()
      .then((s) => { if (!cancelled) setState(s); })
      .catch((e) => {
        if (!cancelled) {
          setState({
            ...IDLE, status: 'error',
            error: e instanceof Error ? e.message : String(e),
          });
        }
      });
    return () => { cancelled = true; };
  }, []);
  return state;
}
