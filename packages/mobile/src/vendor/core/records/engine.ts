/**
 * The shared validation engine: signature → authorship → per-type rules
 * → rate limits. Pure over a ReplicaView; nothing here touches storage,
 * Next, or the network.
 */
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateAuthorship, isDeviceAuthorized, SigchainError } from '../identity';
import type { SigchainState } from '../identity/types';
import type { ReplicaView, Verdict } from './types';
import { REJECTED_TYPES } from './types';
import { validators, VERSIONED, ANON_TYPES, dutyTypeAllowed } from './validators';
import { removedReason } from './removed';
import { closedVerdict } from './closed';

/** Record types the engine can judge. Callers (desktop ingest, mobile
 *  ingest) enforce only these — anything else keeps the legacy path. */
export const KNOWN_TYPES: ReadonlySet<string> = new Set(Object.keys(validators));

const ok: Verdict = { ok: true };
const no = (reason: string, retry = false): Verdict => ({ ok: false, reason, retry });

/** Largest record the engine accepts, as serialized JSON characters.
 *  Attachment bytes are stored apart from their records. */
export const MAX_RECORD_CHARS = 4 * 1024 * 1024;

/** Ingest-side rate limits — deterministic over the records the view
 *  holds, judged by envelope timestamps. */
export const RATE_LIMITS = {
  /** max records per account per rolling 10 minutes, all types */
  recordsPer10Min: 120,
  /** community creations per account per 24h */
  communitiesPerDay: 10,
  /** membership joins per account per hour */
  joinsPerHour: 30,
  /** comments per account per hour */
  commentsPerHour: 60,
  /** T-019: duty-marked private-envelopes (sealed protocol records such
   *  as token issues) per account per rolling 10 minutes. Kept out of
   *  recordsPer10Min so a panel member in a very large private vote is
   *  not throttled like a person posting, but still bounded. */
  dutyEnvelopesPer10Min: 600,
};

/** A private-envelope whose author marked it as sealed protocol
 *  plumbing (T-019). Non-members cannot see inside; members refuse a
 *  marked envelope whose sealed record is not a duty payload. */
export function isDutyEnvelope(data: any): boolean {
  return data?.type === 'private-envelope' && data?.duty === true;
}

const MIN = 60 * 1000;

/** Protocol-generated records that must not count toward user rate
 *  limits: chain/witness/key infra is system-appended, not user intent.
 *  (private-envelopes DO count — each one is a user write — except
 *  duty-marked ones, which have their own limit: isDutyEnvelope.) */
const RATE_EXEMPT = new Set([
  'sigchain-link', 'community-log-entry', 'log-checkpoint', 'community-key',
  // M4b protocol records: panel/token plumbing is bounded by panel
  // parameters, and the ballot-key types have no account to count.
  'panel-key', 'token-request', 'token-issue', 'tally-share',
  'anon-ballot', 'anon-reveal', 'gpoll-answer',
  // ADR 076: device-bound infra, not user intent.
  'duty-key',
]);

async function rateLimited(obj: SignedObject<any>, view: ReplicaView): Promise<boolean> {
  const t = obj.timestamp ?? 0;
  const { type } = obj.data;
  // Exempt types are protocol plumbing bounded elsewhere: left out of the
  // count, and never refused themselves (a refused community-log append
  // strands every record waiting on the log).
  if (RATE_EXEMPT.has(type)) return false;
  const author = obj.data.authorId;
  const byAuthor = view.byAuthor ? await view.byAuthor(author, t - 24 * 60 * MIN) : null;
  // T-019: duty envelopes count only against their own limit.
  if (isDutyEnvelope(obj.data)) {
    const duty = byAuthor
      ? byAuthor.filter((o) => isDutyEnvelope(o.data) && (o.timestamp ?? 0) > t - 10 * MIN).length
      : (await view.heads('private-envelope', (d) => d.authorId === author && d.duty === true))
          .filter((h) => (h.timestamp ?? 0) > t - 10 * MIN).length;
    return duty >= RATE_LIMITS.dutyEnvelopesPer10Min;
  }
  // Counts ALL versions authored in the window (edit spam counts too),
  // via byAuthor when the view provides it; falls back to heads.
  const all = byAuthor
    ? byAuthor.filter((o) => !RATE_EXEMPT.has(o.data?.type) && !isDutyEnvelope(o.data))
    : null;
  const countHeads = async (ty: string, window: number, filter?: (d: any) => boolean) => {
    const heads = await view.heads(ty, (d) => d.authorId === author &&
      !isDutyEnvelope({ ...d, type: ty }) && (!filter || filter(d)));
    return heads.filter((h) => (h.timestamp ?? 0) > t - window).length;
  };
  const count = (ty: string, window: number, filter?: (d: any) => boolean) =>
    all !== null
      ? Promise.resolve(all.filter((o) => o.data?.type === ty &&
          (o.timestamp ?? 0) > t - window && (!filter || filter(o.data))).length)
      : countHeads(ty, window, filter);
  const total = all !== null
    ? all.filter((o) => (o.timestamp ?? 0) > t - 10 * MIN).length
    : (await Promise.all(
        Object.keys(validators)
          .filter((ty) => !RATE_EXEMPT.has(ty))
          .map((ty) => countHeads(ty, 10 * MIN)),
      )).reduce((a, b) => a + b, 0);
  if (total >= RATE_LIMITS.recordsPer10Min) return true;
  if (type === 'community' &&
      (await count('community', 24 * 60 * MIN)) >= RATE_LIMITS.communitiesPerDay) return true;
  if (type === 'membership' && obj.data.status === 'joined' &&
      (await count('membership', 60 * MIN, (d) => d.status === 'joined')) >= RATE_LIMITS.joinsPerHour) return true;
  if (type === 'comment' &&
      (await count('comment', 60 * MIN)) >= RATE_LIMITS.commentsPerHour) return true;
  return false;
}

/**
 * Validate one signed record against the view.
 * Order: signature → authorship → type rules → rate limits.
 * `retry: true` means the verdict may flip once more records land.
 */
export async function validateRecord(
  obj: SignedObject<any>, view: ReplicaView,
  opts: { skipRateLimit?: boolean; local?: boolean } = {},
): Promise<Verdict> {
  const d = obj?.data;
  if (!d || typeof d.type !== 'string' || typeof d.id !== 'string') {
    return no('malformed');
  }
  if (JSON.stringify(obj).length > MAX_RECORD_CHARS) return no('record-too-large');

  // ADR 077 / 080: the published removal list. Final, never retried.
  const removed = removedReason(obj);
  if (removed) return no(removed);

  // 1. Signature — every record, including system ones.
  const sigOk = await CryptoUtilsViem.verifySignedObject(obj as never).catch(() => false);
  if (!sigOk) return no('bad-signature');

  // 2. Authorship. Exceptions: sigchain-link (signature only) and M4b
  //    anon types (signed by a one-time ballot key — the per-type
  //    validator checks data.ballotKey === obj.publicKey and forbids
  //    account fields; never fall through to account authorship).
  const skipAuthorship = d.type === 'sigchain-link' || ANON_TYPES.has(d.type);
  if (!skipAuthorship) {
    const authorId = d.authorId;
    if (typeof authorId !== 'string' || !authorId.startsWith('did:demos:')) {
      return no('bad-author');
    }
    let state;
    try {
      state = await view.sigchain(authorId);
    } catch (e) {
      if (e instanceof SigchainError || /genesis|unknown/i.test(String(e))) {
        return no('unknown-account', true);
      }
      throw e;
    }
    const auth = validateAuthorship(obj, state);
    if (!auth.ok) {
      // ADR 076: a non-device signer may still be a bound duty key.
      // Only reachable on 'unknown-device' — a real but revoked or
      // badly-sequenced device keeps its own reason.
      if (auth.reason === 'unknown-device') {
        const duty = await dutyAuthorship(obj, state, view);
        if (!duty.ok) return duty;
      } else {
        return no(auth.reason ?? 'bad-authorship');
      }
    }
  }

  // Removal blocks new account-authored writes; history is not deleted.
  const removalAuthor = d.authorId ?? (d.type === 'sigchain-link' ? d.accountId : undefined);
  if (typeof removalAuthor === 'string' &&
    await view.head('account-removal', `account-removal|${removalAuthor}`)) return no('removed-account');

  // Immutable types may not carry previousCid (or mergeOf).
  if (!VERSIONED.has(d.type) && (obj.previousCid || d.mergeOf)) return no('immutable');

  // 3. Type dispatch.
  if (REJECTED_TYPES.has(d.type)) return no('not-in-alpha');
  const validate = d.type === 'sigchain-link' ? async () => ok : validators[d.type];
  if (!validate) return no('unknown-type');
  // `local` marks a record this device is about to write — guardrail
  // checks are full then; at ingest, 0.1.5-era payloads limited to the
  // legacy rule keys are stored even when they fail (D13).
  const verdict = await validate(obj, view, { local: opts.local === true });
  if (!verdict.ok) return verdict;
  // Deleted and archived groups accept nothing new (owner, 2026-12-21).
  const closed = await closedVerdict(obj, view);
  if (closed) return no(closed);

  // 4. Rate limits (after type validation so the view queries are cheap).
  // Skipped for sealed-envelope projections: the envelope already counted
  // the write against the author's ingest limit.
  if (!opts.skipRateLimit && !skipAuthorship && (await rateLimited(obj, view))) {
    return no('rate-limited');
  }
  return ok;
}

/**
 * ADR 076 duty authorship: `obj.publicKey` is not a sigchain device —
 * is it a dutyAddress bound to this account by a `duty-key` record?
 * Every version of every binding counts (rotation does not invalidate
 * older duty signatures); revocation comes through the bound device.
 * Acceptance requires the bound device authorized at the record's
 * chainSeq AND chainSeq at/after the binding's own chainSeq AND the
 * record type in scope. Any bound-but-invalid case → 'duty-key-scope'
 * (non-retryable); nothing bound → 'unknown-duty-key' (retryable) for
 * in-scope types — the binding may simply not have arrived yet — while
 * out-of-scope types keep the plain 'unknown-device' verdict.
 */
async function dutyAuthorship(
  obj: SignedObject<any>, state: SigchainState, view: ReplicaView,
): Promise<Verdict> {
  const d = obj.data;
  const addr = (obj.publicKey ?? '').toLowerCase();
  const bound: { deviceAddress: string; chainSeq: number }[] = [];
  for (const head of await view.heads('duty-key', (x) => x.authorId === d.authorId)) {
    for (const v of await view.versions('duty-key', head.data.id)) {
      if (typeof v.data?.dutyAddress === 'string' &&
          v.data.dutyAddress.toLowerCase() === addr &&
          typeof v.data.deviceAddress === 'string') {
        bound.push({
          deviceAddress: v.data.deviceAddress.toLowerCase(),
          chainSeq: v.data.chainSeq ?? 0,
        });
      }
    }
  }
  if (!bound.length) {
    return dutyTypeAllowed(d) ? no('unknown-duty-key', true) : no('unknown-device');
  }
  const seq = d.chainSeq;
  const authorized = bound.some((b) => Number.isInteger(seq) &&
    seq >= b.chainSeq && isDeviceAuthorized(state, b.deviceAddress, seq));
  if (!authorized || !dutyTypeAllowed(d)) return no('duty-key-scope');
  return ok;
}

/* --------------------------- pending queue --------------------------- */

export function createPendingQueue({ max = 5000 } = {}) {
  const queue: SignedObject<any>[] = [];
  return {
    /** Park an object whose verdict was retry:true. */
    add(obj: SignedObject<any>, verdict: Verdict): boolean {
      if (verdict.ok || verdict.retry !== true) return false;
      if (queue.length >= max) queue.shift();
      queue.push(obj);
      return true;
    },
    /**
     * Re-validate everything parked — call whenever new records land.
     * Returns the objects that now validate (and removes them).
     */
    async drain(view: ReplicaView, validate: typeof validateRecord) {
      const accepted: SignedObject<any>[] = [];
      const still: SignedObject<any>[] = [];
      for (const o of queue) {
        const v = await validate(o, view);
        if (v.ok) accepted.push(o);
        else if (v.retry) still.push(o);
      }
      queue.length = 0;
      queue.push(...still);
      return accepted;
    },
    get size() { return queue.length; },
  };
}

export const _rateLimitedForTests = rateLimited;
