'use client';

import type { ReactNode } from 'react';
import type { LightClientState } from '../light/client';
import { Callout } from './ui';

/**
 * Wraps light-client state: loading, no-peer and error states are honest
 * (nothing is faked); children render only when records verified.
 */
export function PeerState({ state, children }: { state: LightClientState; children: ReactNode }) {
  if (state.status === 'idle' || state.status === 'loading') {
    return (
      <div className="empty">
        Contacting peers and verifying records in your browser…
      </div>
    );
  }
  if (state.status === 'no-peers') {
    return (
      <Callout tone="warning">
        <strong>No peers reachable, so the site can&apos;t verify anything right now.</strong>
        {state.peersTried.length > 0 && (
          <> Tried {state.peersTried.length} peer{state.peersTried.length === 1 ? '' : 's'}.</>
        )}{' '}
        Nothing is shown because nothing could be verified.
      </Callout>
    );
  }
  if (state.status === 'error') {
    return (
      <Callout tone="warning">
        <strong>Something went wrong while contacting peers.</strong>
        {state.error && <> ({state.error})</>} Nothing is shown because nothing could be verified.
      </Callout>
    );
  }
  return (
    <>
      <p className="muted" style={{ fontSize: '0.85rem' }}>
        {state.verified} record{state.verified === 1 ? '' : 's'} verified in your browser
        {state.dropped.length > 0 && (
          <>; {state.dropped.length} dropped (failed verification)</>
        )}
        {' '}via {state.peersOk.length} peer{state.peersOk.length === 1 ? '' : 's'}.
      </p>
      {children}
    </>
  );
}
