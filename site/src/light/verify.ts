/**
 * Local verification: every record pulled from a peer is re-checked in
 * the browser by the SAME shared engine a node runs (signature + CID,
 * sigchain authorship, per-type rules, rate limits). Records that fail
 * are dropped — never rendered. A forged record can at worst be ignored;
 * it can never become "true" because a peer served it.
 */
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';
import type { Verdict } from '../../../demos/lib/core/records/types';
import { validateRecord } from '../../../demos/lib/core/records/engine';
import { memoryView } from './memory-view';

export interface DroppedRecord {
  cid: string | undefined;
  reason: string;
}

export interface VerifyResult {
  accepted: SignedObject<any>[];
  dropped: DroppedRecord[];
}

// Same ordering the node's ingest path uses: sigchain links before the
// records they authorize, log entries after what they reference,
// checkpoints last.
const rank = (o: SignedObject<any>): number => {
  const t = (o?.data as { type?: string } | undefined)?.type;
  return t === 'sigchain-link' ? 0
    : t === 'community-log-entry' ? 2
    : t === 'log-checkpoint' ? 3 : 1;
};

const wellFormed = (o: unknown): o is SignedObject<any> => {
  const r = o as SignedObject<any> | null | undefined;
  return !!r && typeof r === 'object' && typeof r.cid === 'string' &&
    typeof r.signature === 'string' && typeof r.publicKey === 'string' &&
    !!r.data && typeof r.data === 'object' &&
    typeof (r.data as any).type === 'string' && typeof (r.data as any).id === 'string';
};

const MAX_PASSES = 4;

/**
 * Validate a fetched record set against a growing view of only the
 * records already accepted — a forged or invalid record can never
 * become part of the evidence another record is judged against.
 */
export async function verifyRecords(records: SignedObject<any>[]): Promise<VerifyResult> {
  const accepted: SignedObject<any>[] = [];
  const dropped: DroppedRecord[] = [];
  // The view reads `accepted` live, so each validation sees exactly the
  // verified-so-far record set — nothing more.
  const view = memoryView(accepted);

  const ordered = [...records].sort((a, b) =>
    rank(a) - rank(b) ||
    (((a?.data as { seq?: number } | undefined)?.seq ?? 0) -
     ((b?.data as { seq?: number } | undefined)?.seq ?? 0)));

  let pending: SignedObject<any>[] = [];
  for (const obj of ordered) {
    if (!wellFormed(obj)) {
      dropped.push({ cid: (obj as any)?.cid, reason: 'malformed' });
      continue;
    }
    const verdict: Verdict = await validateRecord(obj, view)
      .catch((): Verdict => ({ ok: false, reason: 'validation-error' }));
    if (verdict.ok) accepted.push(obj);
    else if (verdict.retry) pending.push(obj);
    else dropped.push({ cid: obj.cid, reason: verdict.reason });
  }

  // `retry` verdicts may flip once the records they depend on are
  // verified (e.g. a proposal whose community arrived later in the
  // page). Re-run passes until stable; whatever still can't verify is
  // dropped honestly.
  for (let pass = 0; pass < MAX_PASSES && pending.length; pass++) {
    const still: SignedObject<any>[] = [];
    let progressed = false;
    for (const obj of pending) {
      const verdict: Verdict = await validateRecord(obj, view)
        .catch((): Verdict => ({ ok: false, reason: 'validation-error' }));
      if (verdict.ok) { accepted.push(obj); progressed = true; }
      else if (verdict.retry) still.push(obj);
      else dropped.push({ cid: obj.cid, reason: verdict.reason });
    }
    pending = still;
    if (!progressed) break;
  }
  for (const obj of pending) dropped.push({ cid: obj.cid, reason: 'unresolvable' });

  return { accepted, dropped };
}
