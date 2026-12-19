import type { SignedObject } from '../vendor/hybrid/storage/types';
import { KNOWN_TYPES } from '../vendor/core/records/engine';

const excluded = new Set(['anon-ballot', 'anon-reveal', 'passwordResetToken', 'verificationToken', 'identityVerification',
  'identity-verification', 'verification-request', 'verification-document', 'verification-credential', 'pgpKey', 'did-document',
  'wallet-did-mapping', 'recovery-setup', 'credentials', 'email', 'password', 'private']);
const sensitive = /^(passwordhash|password|privatekey|secret|seedphrase|mnemonic|credentials|email)$/i;
function containsSensitive(value: unknown, depth = 0): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (depth > 6) return true;
  return Object.entries(value).some(([key, child]) => sensitive.test(key) || containsSensitive(child, depth + 1));
}

export function canPushDirectly(object: SignedObject<unknown>): boolean {
  const data = object.data as Record<string, unknown> | undefined;
  const type = typeof data?.type === 'string' ? data.type : '';
  return (KNOWN_TYPES.has(type) || type === 'sigchain-link' || type === 'node-note') &&
    !excluded.has(type) && !containsSensitive(data);
}

/**
 * `ownAccount`: records this account authored go first. Only this device
 * can deliver them; re-shared records of others usually reach the peer
 * some other way (lab: a draw answer waited behind 840 re-shares).
 */
export function outboundBatch(
  objects: SignedObject<unknown>[], maxBytes = 48 * 1024, rotate = 0, ownAccount?: string,
): SignedObject<unknown>[] {
  const candidates = objects.filter(canPushDirectly);
  const byCid = new Map(candidates.map(object => [object.cid, object]));
  const visited = new Set<string>();
  const ordered: SignedObject<unknown>[] = [];
  const visit = (object: SignedObject<unknown>) => {
    if (visited.has(object.cid)) return;
    visited.add(object.cid);
    const data = object.data as Record<string, any>;
    const parents = [object.previousCid, data.type === 'sigchain-link' ? data.prev : undefined, ...(Array.isArray(data.mergeOf) ? data.mergeOf : [])];
    for (const cid of parents) if (typeof cid === 'string' && byCid.has(cid)) visit(byCid.get(cid)!);
    ordered.push(object);
  };
  const own = (o: SignedObject<unknown>) =>
    !!ownAccount && (o.data as Record<string, any>)?.authorId === ownAccount;
  candidates.sort((a, b) => {
    const x = a.data as Record<string, any>, y = b.data as Record<string, any>;
    return Number(y.type === 'sigchain-link') - Number(x.type === 'sigchain-link') ||
      Number(own(b)) - Number(own(a)) ||
      (x.type === 'sigchain-link' && y.type === 'sigchain-link' ? (x.seq ?? 0) - (y.seq ?? 0) : 0) ||
      String(x.createdAt ?? x.at ?? a.timestamp).localeCompare(String(y.createdAt ?? y.at ?? b.timestamp));
  }).forEach(visit);
  // Round-robin the window start each flush: when the queue exceeds the
  // byte cap a fixed order would starve every record past the cutoff.
  // The parent check below still refuses children whose parents didn't
  // make this batch, so rotation can't orphan a dependency.
  // Own records (and links) stay at the front; only the re-shared tail
  // rotates.
  const head = ordered.findIndex((o) => !own(o) && (o.data as Record<string, any>)?.type !== 'sigchain-link');
  if (rotate > 0 && head >= 0 && ordered.length - head > 1) {
    const tail = ordered.splice(head);
    const k = rotate % tail.length;
    ordered.push(...tail.slice(k), ...tail.slice(0, k));
  }
  const batch: SignedObject<unknown>[] = [];
  const included = new Set<string>();
  // Running size of JSON.stringify({ objects: batch }): each record is
  // serialized once (the old check re-serialized the whole batch for every
  // candidate: ~40 MB per flush for a 900-record queue).
  const encoder = new TextEncoder();
  const sizeOf = new Map<string, number>();
  const bytes = (o: SignedObject<unknown>) => {
    let n = sizeOf.get(o.cid);
    if (n === undefined) { n = encoder.encode(JSON.stringify(o)).byteLength; sizeOf.set(o.cid, n); }
    return n;
  };
  let used = encoder.encode('{"objects":[]}').byteLength;
  // Rotation can place a child ahead of its parent, so pack to a
  // fixpoint: each pass admits records whose pending parents already
  // made the batch, until nothing more fits.
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const object of ordered) {
      if (included.has(object.cid)) continue;
      const data = object.data as Record<string, any>;
      const parents = [object.previousCid, data.type === 'sigchain-link' ? data.prev : undefined, ...(Array.isArray(data.mergeOf) ? data.mergeOf : [])];
      if (parents.some(cid => typeof cid === 'string' && byCid.has(cid) && !included.has(cid))) continue;
      const add = bytes(object) + (batch.length ? 1 : 0);
      if (used + add > maxBytes) continue;
      batch.push(object); included.add(object.cid); used += add; progressed = true;
    }
  }
  return batch;
}
