/**
 * ADR 046: global-poll secret custody + relay outbox. Runs inside the
 * voting duty tick while the account is unlocked (runVotingDutyInner).
 *
 * Custody lifecycle (docs/global-polls.md "Poll secret custody"):
 *   - no local secret, own poll-key head held → unwrap our device's wrap;
 *     no wrap for us → wait.
 *   - no secret and no head → create at once only when this device is
 *     the account's sole live device; otherwise (genesis included) only
 *     after a successful pull since unlock.
 *   - local secret but no head (restored from a backup) → same wait, then
 *     re-publish the root.
 *   - secret whose pubKey differs from the head → the race was lost:
 *     adopt the head's secret via a wrap; if none unwraps, mark a
 *     conflict — answering stops.
 *   - secret matches the head → re-publish a new version whenever the
 *     wraps no longer cover exactly the live recoverable device pubs
 *     (adds new devices, drops revoked ones).
 *
 * Answers travel the 2-hop onion outbox (ADR 039): signed by a one-time
 * ballotKey, NEVER stored locally — the entry is dropped once the cid
 * comes back through normal sync. Strict-wait: fewer than 2 relays →
 * nothing is sent.
 */
import { deviceKeyFromPrivate } from '../../../lib/core/identity/keys';
import { unwrapContentKey, wrapContentKey } from '../../../lib/core/records/sealed';
import {
  newPollSecret, pollPublicKey,
} from '../../../lib/core/voting/ring';
import { gpollAnswerSeq } from '../../../lib/core/gpolls';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import hybridStorage from '../hybrid-storage';
import { serverView } from '../records/server-view';
import { writeRecord } from '../records/write';
import { memberPubKeys, boundDeviceDids } from '../records/envelopes';
import { getUnlocked, listDevices } from '../device/keystore';
import {
  getGpollSecrets, updateGpollSecrets, gpollSecretsUnlocked,
  syncedSinceUnlock, type GpollSecrets,
} from './secrets';
import { elapsedSince } from '../../../lib/core/time';

export interface GpollDutySigner {
  accountId: string;
  privateKey: string;
  did?: string;
}

/** Same precedence as write.ts/envelopes.ts: test signer wins under Jest. */
export function gpollSigner(): GpollDutySigner | null {
  const ts = (globalThis as any).__demosStorage?.testSigner;
  if (process.env.JEST_WORKER_ID && ts?.accountId && ts?.privateKey) return ts;
  const u = getUnlocked();
  return u ? { accountId: u.accountId, privateKey: u.device.privateKey, did: u.device.did } : null;
}

const keyId = (accountId: string) => `poll-key|${accountId}`;
const sortedEq = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

async function liveDevicePubs(accountId: string): Promise<string[]> {
  return (await memberPubKeys(serverView, accountId).catch(() => [])).sort();
}

/**
 * May this device create the poll-key head without a completed pull?
 * Only when it is the account's ONLY live device — then nobody else
 * could have published a head we have not seen. A genesis device with
 * linked devices must wait like everyone else (creation race on
 * existing accounts).
 */
async function soleLiveDevice(me: GpollDutySigner, myAddr: string): Promise<boolean> {
  try {
    const state = await serverView.sigchain(me.accountId);
    const live = Object.entries(state.devices)
      .filter(([, d]) => d.revokedAtSeq === undefined)
      .map(([addr]) => addr.toLowerCase());
    return live.length === 1 && live[0] === myAddr;
  } catch {
    return false;
  }
}

/** Publish `secret` as a new poll-key version covering exactly `pubs`. */
async function publishKey(
  me: GpollDutySigner, secret: string, pubs: string[], previousCid?: string,
): Promise<void> {
  const wraps = pubs.map((p) => wrapContentKey(me.accountId, p, secret));
  const rec = await writeRecord({
    type: 'poll-key', id: keyId(me.accountId),
    pubKey: pollPublicKey(secret), wraps,
  }, previousCid ? { previousCid } : {});
  await updateGpollSecrets((cur) => ({
    ...cur, secret, conflict: false,
    publishedCid: rec.cid, publishedFor: pubs,
  }));
}

async function custodyTick(me: GpollDutySigner): Promise<void> {
  const doc = await getGpollSecrets();
  const myAddr = deviceKeyFromPrivate(me.privateKey).address.toLowerCase();
  const head = await serverView.head('poll-key', keyId(me.accountId))
    .catch(() => undefined);
  let secret = doc.secret;

  if (head && (!secret || pollPublicKey(secret) !== head.data.pubKey)) {
    // Adopt the head's secret: the wrap that opens under our device key
    // AND derives the head's pubKey is ours (defends against a wrap
    // carrying a stale/different secret).
    let adopted: string | null = null;
    for (const w of (head.data.wraps ?? [])) {
      const s = unwrapContentKey(me.privateKey, me.accountId, w);
      if (s && pollPublicKey(s) === head.data.pubKey) { adopted = s; break; }
    }
    if (adopted) {
      const adoptedSecret = adopted;
      secret = adoptedSecret;
      await updateGpollSecrets((cur) => ({ ...cur, secret: adoptedSecret, conflict: false }));
    } else if (secret) {
      // We hold the losing key of a creation race and can't adopt the
      // winning head — stop answering, surface the state.
      if (!doc.conflict) {
        await updateGpollSecrets((cur) => ({ ...cur, conflict: true }));
      }
      return;
    } else {
      return; // no wrap for this device yet — wait for a re-wrap
    }
  }

  if (!head) {
    // Creation rules: only the account's sole live device may create at
    // once — every other device (genesis included, when siblings exist)
    // waits for one successful pull since unlock, then creates if the
    // head is still absent. A restored secret follows the same gate.
    const sole = await soleLiveDevice(me, myAddr);
    if (!sole && !syncedSinceUnlock(`${me.accountId}|${myAddr}`)) return;
    secret ??= newPollSecret();
    const pubs = await liveDevicePubs(me.accountId);
    try {
      await publishKey(me, secret, pubs);
    } catch { /* raced or rejected — retry next tick */ }
    return;
  }

  // secret + head pubKey match — custody of the wraps.
  const pubs = await liveDevicePubs(me.accountId);
  const wraps = head.data.wraps ?? [];
  let need: boolean;
  const cur = await getGpollSecrets();
  if (cur.conflict) {
    await updateGpollSecrets((c) => ({ ...c, conflict: false }));
  }
  if (cur.publishedCid === head.cid && cur.publishedFor) {
    // We published this head — the covered set is exactly known.
    need = !sortedEq([...cur.publishedFor].sort(), pubs);
  } else {
    // Foreign-published head: wraps carry no device attribution, so the
    // best check is count + "a wrap opens for us".
    need = wraps.length !== pubs.length ||
      !wraps.some((w: Parameters<typeof unwrapContentKey>[2]) => {
        try { return !!unwrapContentKey(me.privateKey, me.accountId, w); }
        catch { return false; }
      });
  }
  if (!need) {
    // Adopted/foreign head that looks covered — remember it so later
    // same-count swaps are caught by the publishedFor comparison.
    if (cur.publishedCid !== head.cid) {
      await updateGpollSecrets((c) => ({
        ...c, publishedCid: head.cid, publishedFor: pubs,
      }));
    }
    return;
  }
  try {
    await publishKey(me, secret!, pubs, head.cid);
  } catch { /* previousCid raced a newer head — retry next tick */ }
}

/**
 * Relay outbox: send queued gpoll-answer records over ≥2 hops; drop the
 * entry once its cid is held (it came back through sync). Same rules as
 * the M4b-4 voter outbox — strict-wait, relayRetryMs backoff.
 */
async function outboxTick(me: GpollDutySigner, now: number): Promise<void> {
  const doc = await getGpollSecrets();
  const outbox = doc.outbox ?? [];
  if (!outbox.length) return;
  const { buildOnion } = await import('../../../lib/core/relay/onion');
  const { pickRoute, postOnion, relayRetryMs } = await import('../relay/client');
  const { countSent } = await import('../relay/pool');
  const { validateRecord } = await import('../../../lib/core/records/engine');
  let changed = false;
  const done = new Set<string>();
  const touched = new Map<string, { firstSentAt?: number; lastSentAt?: number; lastTriedAt?: number; attempts: number; lastCheckedAt?: number }>();
  for (const entry of outbox) {
    if (await serverView.getByCid(entry.cid).catch(() => undefined)) {
      done.add(entry.cid); changed = true; continue;
    }
    // A held answer for the same poll+tag at this seq or newer (e.g.
    // written on another device of this account, or redelivered by a
    // peer) supersedes an unsent one.
    const d = (entry.record as SignedObject<any>)?.data;
    if (d?.pollId && d?.tag) {
      const sameTag = (await serverView.heads('gpoll-answer',
        (h: any) => h.pollId === d.pollId && h.tag === d.tag)
        .catch(() => [])) as SignedObject<any>[];
      if (sameTag.some((r) => (gpollAnswerSeq(r.data) ?? 0) >= (gpollAnswerSeq(d) ?? 0))) {
        done.add(entry.cid); changed = true; continue;
      }
    }
    // Retry backoff (UX): 5, 10 min, then the 20-min relayRetryMs
    // ceiling; the first retry waits past the worst-case two-hop
    // delivery (2×120 s mix delay plus pull-back) so a slow first
    // copy isn't resent.
    const retryMs = Math.min(relayRetryMs(),
      300_000 * 2 ** Math.max(0, entry.attempts - 1));
    // lastTriedAt throttles refused sends; lastSentAt is the fallback
    // for entries written before the field existed.
    const lastTry = entry.lastTriedAt ?? entry.lastSentAt;
    const due = lastTry === undefined || elapsedSince(now, lastTry) > retryMs;
    // Dead on arrival: a non-retryable verdict can never flip, so the
    // record could only be re-relayed forever. Retryable misses (a ring
    // key not yet landed) stay queued. Before pickRoute so a dead entry
    // leaves even with no relays in range, throttled to once per
    // window (the verdict can only flip when more records land).
    const checkDue = entry.lastCheckedAt === undefined ||
      elapsedSince(now, entry.lastCheckedAt) > retryMs;
    if (!due && !checkDue) continue;
    if (checkDue) {
      const verdict = await validateRecord(
        entry.record as SignedObject<any>, serverView,
        { skipRateLimit: true, local: true }).catch(() => null);
      entry.lastCheckedAt = now;
      touched.set(entry.cid, {
        firstSentAt: entry.firstSentAt, lastSentAt: entry.lastSentAt,
        lastTriedAt: entry.lastTriedAt, attempts: entry.attempts,
        lastCheckedAt: entry.lastCheckedAt,
      });
      changed = true;
      if (verdict && verdict.ok !== true && verdict.retry !== true) {
        done.add(entry.cid); continue;
      }
    }
    if (!due) continue;
    // Own-account devices (current + revoked) can never be a hop — the
    // same owner holding two legs would re-link the vote.
    const boundDids = (deviceDid: string) =>
      boundDeviceDids(serverView, deviceDid).catch(() => [deviceDid.toLowerCase()]);
    const ownDeviceDids = (await listDevices().catch(() => []))
      .map((d) => `did:ethr:${d.entry.address}`);
    const ownDids = new Set(ownDeviceDids);
    for (const d of ownDeviceDids) for (const b of await boundDids(d)) ownDids.add(b);
    const route = await pickRoute(me.did, undefined, ownDids, boundDids).catch(() => null);
    if (!route) continue; // waiting for relays — never sent, never stored
    try {
      const msg = buildOnion(entry.record as any, route, now);
      const headers = await hybridStorage.peerAuthHeaders(`${route[0].origin}/api/relay/onion`);
      const res = await postOnion(route[0].origin, msg, headers);
      const ok = res.ok;
      // A POST that reached the wire counts as an attempt — accepted or
      // refused. Without this, a 429/5xx re-POSTs every duty tick and
      // keeps the sender's own relay rate-limit bucket permanently full.
      entry.lastTriedAt = now;
      entry.attempts++;
      if (ok) {
        entry.firstSentAt ??= now;
        entry.lastSentAt = now;
        countSent();
      }
      touched.set(entry.cid, {
        firstSentAt: entry.firstSentAt, lastSentAt: entry.lastSentAt,
        lastTriedAt: entry.lastTriedAt, attempts: entry.attempts,
        lastCheckedAt: entry.lastCheckedAt,
      });
      changed = true;
    } catch { /* nothing reached the wire — retry next tick */ }
  }
  if (!changed) return;
  await updateGpollSecrets((cur) => {
    cur.outbox = (cur.outbox ?? []).filter((e) => !done.has(e.cid));
    for (const e of cur.outbox) {
      const t = touched.get(e.cid);
      if (t) {
        e.firstSentAt = t.firstSentAt; e.lastSentAt = t.lastSentAt;
        e.lastTriedAt = t.lastTriedAt; e.attempts = t.attempts;
        e.lastCheckedAt = t.lastCheckedAt ?? e.lastCheckedAt;
      }
    }
    return cur;
  });
}

/** One custody + outbox pass; called from runVotingDutyInner. */
export async function runGpollDuty(me: GpollDutySigner, now: number): Promise<void> {
  if (!gpollSecretsUnlocked()) return;
  await custodyTick(me);
  await outboxTick(me, now);
}

export type { GpollSecrets };
