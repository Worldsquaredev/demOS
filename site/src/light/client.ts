/**
 * The light client: bootstrap → fetch → verify → project. Everything
 * lives in memory for the lifetime of the page — no localStorage, no
 * sessionStorage, no IndexedDB, no cookies. "Saves nothing" is literal.
 */
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';
import { fetchFromPeers, type FetchOutcome } from './transport';
import { verifyRecords, type DroppedRecord } from './verify';
import { project, type Projection } from './project';

export interface LightClientState {
  status: 'idle' | 'loading' | 'ready' | 'no-peers' | 'error';
  peersTried: string[];
  peersOk: string[];
  fetched: number;
  verified: number;
  dropped: DroppedRecord[];
  projection?: Projection;
  records?: SignedObject<any>[];
  error?: string;
}

export async function runLightClient(): Promise<LightClientState> {
  let outcome: FetchOutcome;
  try {
    outcome = await fetchFromPeers();
  } catch (e) {
    return {
      status: 'error',
      peersTried: [], peersOk: [], fetched: 0, verified: 0, dropped: [],
      error: e instanceof Error ? e.message : String(e),
    };
  }
  if (!outcome.peersOk.length) {
    return {
      status: 'no-peers',
      peersTried: outcome.peersTried, peersOk: [],
      fetched: 0, verified: 0, dropped: [],
    };
  }
  const { accepted, dropped } = await verifyRecords(outcome.records);
  const projection = await project(accepted);
  return {
    status: 'ready',
    peersTried: outcome.peersTried,
    peersOk: outcome.peersOk,
    fetched: outcome.records.length,
    verified: accepted.length,
    dropped,
    projection,
    records: accepted,
  };
}
