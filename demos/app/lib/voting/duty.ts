/**
 * M4b-3a (ADR 037): the anonymous-voting duty loop. Each tick, the local
 * account carries out its roles on every held anonymous vote:
 *   a. publish its panel key when drawn into a pool,
 *   b. issue blind signatures on token-requests addressed to it,
 *   c. progress its own pending vote: requests → issues → sealed ballot,
 *   d. after close: reveal its ballot key / publish tally-share entries,
 *   e. log OTHER nodes' held anon records into community logs in batches
 *      (its own anon records are never self-logged — unlinkability).
 * Everything is idempotent: state lives in the records themselves plus
 * the encrypted local secrets file (lib/voting/secrets.ts).
 */
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha256';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import { getUnlocked, listDevices } from '../device/keystore';
import { getDutyKey, ensureDutyKeyPublished } from '../device/duty-key';
import hybridStorage from '../hybrid-storage';
import { serverView } from '../records/server-view';
import { writeRecord, appendCommunityLogBatch } from '../records/write';
import {
  memberPubKeys, dutyPubKeys, boundDeviceDids, communityKeyHead, contentKeyFor,
} from '../records/envelopes';
import { isMember } from '../../../lib/core/records/views';
import { logEntries } from '../../../lib/core/records/logchain';
import {
  votePanel, sealChoice, openShare, canonicalSigners, sealRevealKey, votingKeyLost,
  sealedCountedSet,
} from '../../../lib/core/voting/anon';
import {
  panelKeygen, blind, signBlinded, unblind, verifyBlindIssue, tokenMessage, G1Point,
} from '../../../lib/core/voting/blind';
import {
  getVoteSecrets, updateVoteSecrets, secretsUnlocked,
  getDutySecrets, updateDutySecrets, dutySecretsAvailable,
  type VoterSecrets,
} from './secrets';
import { effectiveRules, proposalRules } from '../../../lib/core/records/views';
import {
  dueDecisionPoll, stageEligible, effectiveEnd, countedBallotCids, stagePollOptions,
  stageOfPollId, consentRounds, choicePollOptions, canonicalClose,
} from '../../../lib/core/governance/flow';
import { dueRolePolls } from '../../../lib/core/governance/roles';
import { elapsedSince } from '../../../lib/core/time';
import { serialRunner } from '../../../lib/core/serial-runs';

const env = (k: string, d: number) => {
  const n = Number(process.env[k]);
  return Number.isFinite(n) && n >= 0 ? n : d;
};
const tokenTimeoutMs = () => env('DEMOS_TOKEN_TIMEOUT_MS', 30 * 60_000);
const anonDelayMs = () => env('DEMOS_ANON_DELAY_MS', 3_600_000);
const anonLogDelayMs = () => env('DEMOS_ANON_LOG_DELAY_MS', 600_000);
const rand = (max: number) => Math.floor(Math.random() * Math.max(0, max));

interface DutySigner {
  accountId: string;
  privateKey: string;
  did?: string;
  /** ADR 076: when the device is locked this carries the duty key —
   *  DUTY_TYPES writes go through writeRecord's explicit signer so the
   *  record is authored by `dutyAddress`, verifiable via the duty-key
   *  binding. Undefined while unlocked (device key signs). */
  duty?: { accountId: string; privateKey: string; publicKey: string; did?: string };
}

/** Same precedence as write.ts/envelopes.ts: test signer wins under
 *  Jest. A locked device signs with its duty key — it can only author
 *  DUTY_TYPES records; the engine refuses anything else. */
async function dutySigner(): Promise<DutySigner | null> {
  const ts = (globalThis as any).__demosStorage?.testSigner;
  if (process.env.JEST_WORKER_ID && ts?.accountId && ts?.privateKey) return ts;
  const u = getUnlocked();
  if (u) return { accountId: u.accountId, privateKey: u.device.privateKey, did: u.device.did };
  const dk = await getDutyKey().catch(() => null);
  if (!dk) return null;
  return {
    accountId: dk.accountId, privateKey: dk.privateKey, did: dk.did,
    duty: {
      accountId: dk.accountId, privateKey: dk.privateKey,
      publicKey: dk.address, did: dk.did,
    },
  };
}

/** Write a DUTY_TYPES record: device-signed while unlocked, duty-key
 *  signed while locked. */
async function dutyWrite<T extends Record<string, any>>(
  me: DutySigner, data: T, opts: { previousCid?: string } = {},
) {
  return writeRecord(data,
    me.duty ? { ...opts, signer: me.duty } : opts);
}

/** A share holder's wrap targets: every live device pubkey (back-compat)
 *  plus every bound duty pubkey (ADR 076 — a locked holder opens its
 *  share with the duty key). */
async function holderPubKeys(hid: string): Promise<string[]> {
  const dev = await memberPubKeys(serverView, hid).catch(() => [] as string[]);
  const duty = await dutyPubKeys(serverView, hid).catch(() => [] as string[]);
  return [...new Set([...dev, ...duty])];
}

const base = (kind: string, id: string) => `${kind}:${id}`;

/** When a close first became writable (all ballots held) per poll —
 *  in-memory only: a restart just restarts this member's stagger. */
const closeReadyAt = new Map<string, number>();
const closeStaggerMs = () => env('DEMOS_CLOSE_STAGGER_MS', 60_000);

/** Stable per-record delay in [0, max) — survives restarts, unlike a
 *  fresh Math.random() each tick. */
function stableDelay(salt: string, cid: string, max: number): number {
  if (max <= 0) return 0;
  const h = sha256(`${salt}|${cid}`);
  let x = BigInt(0);
  for (let i = 0; i < 8; i++) x = (x << BigInt(8)) | BigInt(h[i]);
  return Number(x % BigInt(max));
}

/** Deterministic per-vote duty for one anonymous parent. */
async function dutyForVote(
  me: DutySigner, kind: 'poll' | 'election', id: string, now: number,
): Promise<void> {
  const parent = await serverView.head(kind, id);
  const pd = parent?.data;
  if (!pd || pd.anonymous !== true) return;
  // 5c/A: a superseded consent round is dead — no closes, seals,
  // reminders or token work for it.
  if (kind === 'poll' && typeof pd.proposalId === 'string' &&
      stageOfPollId(pd.proposalId, id)?.stage === 'consent') {
    const r = (await consentRounds(serverView, pd.proposalId))
      .find((x) => x.poll.data.id === id);
    if (r?.superseded) return;
  }
  // Effective end: a valid decision-close record moves the close earlier
  // (5b/D); every 'closed' check below uses it.
  const end = await effectiveEnd(serverView, parent);
  const closed = Number.isFinite(end) && now > end;
  // Skip long-dead votes (and undated ones that never opened).
  if (closed && now - end > 30 * 86400_000) return;
  const panel = await votePanel(serverView, kind, id);
  if (!panel) return;
  const vb = base(kind, id);
  // ADR 076: locked → only the duty-keyed (v2) doc exists to us; the
  // account-keyed fields (choice, reveal keys) are invisible and every
  // DUTY_TYPES write below goes through the duty signer.
  const locked = !secretsUnlocked();
  const getS = locked ? getDutySecrets : getVoteSecrets;
  const updS = locked ? updateDutySecrets : updateVoteSecrets;

  /* ---------------- a. panel key ---------------- */
  if (!closed && panel.pool.includes(me.accountId)) {
    const have = await getS(kind, id);
    const secrets = have?.panel?.blsSk
      ? have
      : await updS(kind, id, (cur) => {
          if (!cur.panel?.blsSk) {
            const kg = panelKeygen();
            cur.panel = { blsSk: bytesToHex(kg.sk), blsPk: kg.pk, pop: kg.pop };
          }
          return cur;
        });
    const myKey = await serverView.head('panel-key', `${vb}|${me.accountId}`);
    if (!myKey && secrets.panel?.blsPk) {
      try {
        await dutyWrite(me, {
          type: 'panel-key', id: `${vb}|${me.accountId}`,
          voteKind: kind, voteId: id, blsPk: secrets.panel.blsPk, pop: secrets.panel.pop,
        });
      } catch { /* another tick or node may beat us — idempotent */ }
    }
  }

  /* 5b/D+5d: once this device holds every eligible response on a
   *  closeWhenAllResponded poll, write its own decision-close —
   *  `${pollId}|close|${authorId}`, one per member. Any held valid
   *  close ends the poll early; the canonical one (lowest cid) is what
   *  every replica counts. A per-member stagger spreads the write so
   *  peers usually see a close before writing their own. */
  if (!closed && kind === 'poll' && pd.ruleSnapshot?.closeWhenAllResponded === true &&
      Array.isArray(pd.eligibleVoterIds) && pd.eligibleVoterIds.length > 0 &&
      !(await canonicalClose(serverView, id))) {
    const counted = await countedBallotCids(serverView, parent, 'poll');
    if (counted.length === pd.eligibleVoterIds.length) {
      const readyAt = closeReadyAt.get(id) ?? now;
      closeReadyAt.set(id, readyAt);
      if (elapsedSince(now, readyAt) >= stableDelay(me.accountId, id, closeStaggerMs())) {
        try {
          await dutyWrite(me, {
            type: 'decision-close', id: `${id}|close|${me.accountId}`,
            pollId: id, ballotCids: counted,
          });
        } catch { /* our close already written or a peer's ingest raced — idempotent */ }
      }
    }
  }

  const secrets = await getS(kind, id);
  const blsSk = secrets?.panel?.blsSk;

  /* ---------------- b. issue tokens ---------------- */
  if (!closed && blsSk) {
    const allReqs = await serverView.heads('token-request',
      (d) => base(d.voteKind, d.voteId) === vb);
    const reqs = allReqs.filter((r) => r.data.panelId === me.accountId);
    for (const req of reqs) {
      if (await serverView.head('token-issue', req.data.id)) continue;
      try {
        const blindSig = signBlinded(hexToBytes(blsSk), req.data.blinded);
        await dutyWrite(me, {
          type: 'token-issue', id: req.data.id,
          voteKind: kind, voteId: id,
          voterId: req.data.authorId, blindSig,
        });
      } catch (e) { console.warn('[duty] token-issue failed:', (e as Error)?.message ?? e); /* invalid blinded point / raced — next tick */ }
    }
  }

  /* ---------------- c. voter progress ---------------- */
  const v = secrets?.voter;
  // Sealed polls never sign a ballot after the effective end — a
  // coarseStamped timestamp is no longer clamped into the window, so it
  // would only produce an inWindow-invalid record. Locked: the choice
  // itself is invisible — the tick proceeds only with a matching
  // precomputed `sealed` (or a withdrawal, which carries no choice).
  const rev = v?.choiceRev ?? 0;
  const canBallot = locked
    ? v?.withdraw === true || v?.sealed?.forChoiceRev === rev
    : !!(v?.choice || v?.withdraw);
  if (v?.pending && canBallot && !(closed && pd.finality === 'sealed')) {
    await voterTick(me, kind, id, pd, panel, v, closed, now, locked, updS);
  }
  // M4b-4: outbox entries outlive `pending` — a vote is only cast once
  // the relayed record is held locally again.
  if (v?.outbox?.length) {
    await outboxTick(me, kind, id, v, now, updS);
  }

  /* ---------------- d. after close ---------------- */
  if (closed) {
    /* 5b/E sealed finality: keep relaying the ballot until the counted
     *  set is final — a relay may already have handed it to a
     *  shareholder who seals it. Only then is the verdict honest:
     *  not-counted when the ballot's cid is absent from the final set,
     *  counted when it is present. */
    if (pd.finality === 'sealed' && v && (v.pending || v.outbox?.length)) {
      const sc = await sealedCountedSet(serverView, kind, id, now);
      if (sc?.final) {
        const counted = (v.ballotCids ?? []).some((c) => sc.cids.has(c));
        if (!counted) {
          await updS(kind, id, (cur) => {
            if (cur.voter) {
              cur.voter.outbox = [];
              cur.voter.pending = false;
              cur.voter.notCounted = true;
            }
            return cur;
          });
        } else if (v.pending) {
          await updS(kind, id, (cur) => {
            if (cur.voter) cur.voter.pending = false;
            return cur;
          });
        }
      }
    }
    /* 5b/E: 10 min after the effective end each shareholder seals the
     *  ballots it held (timestamp ≤ end) — sealed polls count only
     *  ballots in the final counted set. No upper bound: a panel that
     *  was offline at the close still seals when it comes back. */
    if (pd.finality === 'sealed' && panel.shareholders.includes(me.accountId) &&
        now >= end + 10 * 60_000 &&
        !(await serverView.head('tally-seal', `${vb}|seal|${me.accountId}`))) {
      const cids: string[] = [];
      for (const cid of await countedBallotCids(serverView, parent, kind)) {
        const rec = await serverView.getByCid(cid).catch(() => undefined);
        if (rec && (rec.timestamp ?? 0) <= end) cids.push(cid);
      }
      try {
        await dutyWrite(me, {
          type: 'tally-seal', id: `${vb}|seal|${me.accountId}`,
          voteKind: kind, voteId: id, ballotCids: cids,
        });
      } catch { /* sealed window passed or raced — next tick rechecks */ }
    }
    // The voter's own anon-reveal needs the reveal key — v1 only, so a
    // locked device defers it to the next unlocked tick (panel
    // tally-shares open the ballot anyway under sealed finality).
    if (!locked && v?.ballotCids?.length && !v.revealedCid) {
      await revealTick(me, kind, id, v, now);
    }
    if (panel.shareholders.includes(me.accountId)) {
      await shareholderTick(me, kind, id, pd.communityId, panel.shareholders, vb);
    }
  }
}

async function voterTick(
  me: DutySigner, kind: 'poll' | 'election', id: string, pd: any,
  panel: NonNullable<Awaited<ReturnType<typeof votePanel>>>,
  v: VoterSecrets, closed: boolean, now: number,
  locked: boolean,
  updS: typeof updateVoteSecrets,
): Promise<void> {
  const vb = base(kind, id);
  const end = pd.endDate ? Date.parse(pd.endDate) : NaN;
  // Field-wise merge under the update mutex against the CURRENT doc —
  // never replace the voter snapshot wholesale: a POSTed vote change
  // landing mid-tick must survive (choiceRev guard on `pending`).
  const submittedRev = v.choiceRev ?? 0;
  const dirty = () => updS(kind, id, (cur) => {
    const curV = cur.voter;
    if (!curV || curV.ballotKey !== v.ballotKey) { cur.voter = v; return cur; }
    const reqIds = new Set(curV.requests.map((x) => x.panelId));
    curV.requests.push(...v.requests.filter((x) => !reqIds.has(x.panelId)));
    // Field updates on existing requests (publish flips) merge too —
    // only new panelIds are pushed above.
    for (const s of v.requests) {
      const e = curV.requests.find((x) => x.panelId === s.panelId);
      if (e && s.published === true && e.blinded === s.blinded) e.published = true;
    }
    const issIds = new Set(curV.issued.map((x) => x.panelId));
    curV.issued.push(...v.issued.filter((x) => !issIds.has(x.panelId)));
    curV.token ??= v.token;
    curV.keyLost ??= v.keyLost;
    curV.submitAfter ??= v.submitAfter;
    curV.revealAfter ??= v.revealAfter;
    for (const c of v.ballotCids) if (!curV.ballotCids.includes(c)) curV.ballotCids.push(c);
    if (v.keyByCid) {
      curV.keyByCid ??= {};
      Object.assign(curV.keyByCid, v.keyByCid);
    }
    curV.revealedCid ??= v.revealedCid;
    curV.sealed ??= v.sealed;
    if (v.keysByRev) {
      curV.keysByRev ??= {};
      Object.assign(curV.keysByRev, v.keysByRev);
    }
    if (v.sealedSends?.length) {
      curV.sealedSends ??= [];
      for (const s of v.sealedSends) {
        if (!curV.sealedSends.some((e) => e.cid === s.cid)) curV.sealedSends.push(s);
      }
    }
    // Outbox merges per cid: new entries push; send-progress fields
    // update from whichever side advanced them.
    // Replaced unsent ballots drop out of the stored doc entirely —
    // they never travelled, so nothing can chain to them.
    if (v.droppedCids?.length) {
      const drop = new Set(v.droppedCids);
      curV.ballotCids = curV.ballotCids.filter((c) => !drop.has(c));
      curV.outbox = (curV.outbox ?? []).filter((o) => !drop.has(o.cid));
      if (curV.keyByCid) for (const c of drop) delete curV.keyByCid[c];
    }
    curV.outbox ??= [];
    for (const s of v.outbox ?? []) {
      const e = curV.outbox.find((x) => x.cid === s.cid);
      if (!e) { curV.outbox.push({ ...s }); continue; }
      e.firstSentAt ??= s.firstSentAt;
      if ((s.lastSentAt ?? 0) > (e.lastSentAt ?? 0)) {
        e.lastSentAt = s.lastSentAt;
      }
      if ((s.lastTriedAt ?? 0) > (e.lastTriedAt ?? 0)) {
        e.lastTriedAt = s.lastTriedAt;
        e.attempts = Math.max(e.attempts, s.attempts);
      }
      if ((s.lastCheckedAt ?? 0) > (e.lastCheckedAt ?? 0)) {
        e.lastCheckedAt = s.lastCheckedAt;
      }
    }
    // `pending=false` applies only when the doc still carries the
    // choiceRev this tick submitted — a newer choice stays pending so
    // the next tick submits it as a new version.
    if (v.pending === false && curV.choiceRev === submittedRev) curV.pending = false;
    cur.voter = curV;
    return cur;
  });

  // A device whose secrets no longer pair with its published
  // token-requests can never complete a token — stop republishing and
  // flag it so the UI says the voting key was lost.
  if (await votingKeyLost(serverView, kind, id, me.accountId, v.requests)) {
    if (v.keyLost !== true) { v.keyLost = true; await dirty(); }
    return;
  }

  // Panel keys currently published.
  const keys = new Map<string, string>();
  for (const k of await serverView.heads('panel-key', (d) => base(d.voteKind, d.voteId) === vb)) {
    if (typeof k.data.authorId === 'string') keys.set(k.data.authorId, k.data.blsPk);
  }

  // Adopt valid issues addressed to me (pairing-checked before unblind).
  // An issue that exists but can never be adopted — the pairing check
  // fails, or its request's blinding secret was lost — marks that panel
  // member unresponsive so the redraw below doesn't wait on it.
  const unresponsive = new Set<string>();
  const issues = await serverView.heads('token-issue',
    (d) => base(d.voteKind, d.voteId) === vb && d.voterId === me.accountId);
  let changed = false;
  for (const iss of issues) {
    const issuer = iss.data.authorId;
    if (v.issued.some((i) => i.panelId === issuer)) continue;
    const req = v.requests.find((r) => r.panelId === issuer);
    const pk = req && keys.get(issuer);
    if (!pk || !verifyBlindIssue(req.blinded, iss.data.blindSig, pk)) {
      console.warn(`[duty] ${me.accountId.slice(-8)} ${vb.slice(-8)} issue from ${issuer.slice(-8)} skipped: req=${!!req} pk=${!!pk}`);
      if (!req || pk) unresponsive.add(issuer);
      continue;
    }
    v.issued.push({ panelId: issuer, sig: iss.data.blindSig });
    changed = true;
  }

  // Crash recovery: a request persisted but never marked published is
  // re-published with its stored blinded value (the record id is
  // derived from voter+panel, so re-writing the same blinded is
  // idempotent; if it already exists we just flip the flag).
  // Locked: token-request records are authored by the voter's device
  // key — outside duty scope — so republication/expansion wait for
  // unlock. Issue adoption and the sealed-ballot send still run.
  for (const req of locked ? [] : v.requests) {
    if (req.published !== false) continue;
    const rid = `${vb}|${me.accountId}|${req.panelId}`;
    if (await serverView.head('token-request', rid)) {
      req.published = true; changed = true; continue;
    }
    try {
      await writeRecord({
        type: 'token-request', id: rid,
        voteKind: kind, voteId: id, voterId: me.accountId,
        panelId: req.panelId, blinded: req.blinded,
      });
      req.published = true; changed = true;
    } catch { /* leave unpublished — next tick retries */ }
  }

  // Request expansion: first t key-holders, then one more per timed-out
  // or unusable pending request — never beyond maxRequests. Requests
  // published under a blinding factor this secrets file no longer holds
  // (a tick that crashed between record write and secrets write) can
  // never be adopted either — they count as unresponsive immediately.
  if (!closed && !locked && v.issued.length < panel.t) {
    const published = await serverView.heads('token-request',
      (d) => base(d.voteKind, d.voteId) === vb && d.voterId === me.accountId);
    const haveSecret = new Set(v.requests.map((r) => r.panelId));
    const stranded = published.filter((r) => !haveSecret.has(r.data.panelId)).length;
    for (const r of published) if (!haveSecret.has(r.data.panelId)) unresponsive.add(r.data.panelId);
    const pending = v.requests.filter(
      (r) => !v.issued.some((i) => i.panelId === r.panelId));
    const timedOut = stranded + pending.filter(
      (r) => unresponsive.has(r.panelId) || elapsedSince(now, r.requestedAt) > tokenTimeoutMs()).length;
    const wanted = Math.min(panel.t + timedOut, panel.maxRequests);
    for (const cand of panel.pool) {
      if (v.issued.length >= panel.t || v.requests.length >= wanted) break;
      if (!keys.has(cand) || v.requests.some((r) => r.panelId === cand)) continue;
      // Another tick (restarted, or pre-coalescing) may already have
      // published this request — its r is gone from secrets, so the
      // slot is unusable; skip rather than clash on the immutable id.
      if (await serverView.head('token-request', `${vb}|${me.accountId}|${cand}`)) continue;
      const { blinded, r } = blind(tokenMessage(id, v.ballotKey));
      // Persist BEFORE publish: a crash between the two must never
      // leave a published request whose r is unrecoverable.
      v.requests.push({
        panelId: cand, r: r.toString(16), blinded,
        requestedAt: now, published: false,
      });
      const merged = await dirty();
      // The merge is authoritative: a request for this panelId landing
      // mid-tick (another tick's trailing pass, a fresh vote change)
      // wins over ours. Publishing our stale blinding factor would mint
      // an immutable record whose secret no secrets doc holds — the
      // same unadoptable clash the crash-recovery path exists to heal.
      const curReq = merged?.voter?.requests.find((x) => x.panelId === cand);
      if (!curReq || curReq.blinded !== blinded) {
        v.requests = v.requests.filter(
          (x) => !(x.panelId === cand && x.blinded === blinded));
        continue;
      }
      try {
        await writeRecord({
          type: 'token-request', id: `${vb}|${me.accountId}|${cand}`,
          voteKind: kind, voteId: id, voterId: me.accountId,
          panelId: cand, blinded,
        });
        const req = v.requests.find((x) => x.panelId === cand)!;
        req.published = true;
        changed = true;
      } catch {
        // Record not stored — keep the unpublished entry (with its r);
        // the next tick republishes the same blinded value.
        break;
      }
    }
  }

  if (v.issued.length >= panel.t) {
    if (!v.token) {
      const signers = canonicalSigners(
        panel.pool, v.issued.map((i) => i.panelId), panel.t);
      if (signers.length < panel.t) { if (changed) await dirty(); return; }
      const pts = signers.map((s) => {
        const iss = v.issued.find((i) => i.panelId === s)!;
        const req = v.requests.find((r) => r.panelId === s)!;
        return G1Point.fromHex(unblind(iss.sig, BigInt(`0x${req.r}`)));
      });
      v.token = {
        signers,
        aggSig: bytesToHex(
          pts.reduce((a, p) => a.add(p)).toRawBytes(true)),
      };
      changed = true;
    }
    if (v.submitAfter === undefined) {
      const untilEnd = Number.isFinite(end) ? end - 60_000 - now : 0;
      v.submitAfter = now + rand(Math.min(anonDelayMs(), untilEnd));
      changed = true;
    }
    if (now >= v.submitAfter) {
      // Re-vote chaining: a prior ballot that never left the outbox is
      // replaced by a fresh root under the same id — it never travels,
      // so no node can hold it to reject the root as id-exists. Once it
      // was sent or held, chain to it; receivers keep a retryable
      // missing-parent until the parent lands.
      let prev: string | undefined;
      let prevRecord: SignedObject<any> | undefined;
      const lastCid = v.ballotCids[v.ballotCids.length - 1];
      if (lastCid) {
        const held = await serverView.getByCid(lastCid).catch(() => undefined);
        const entry = (v.outbox ?? []).find((o) => o.cid === lastCid);
        if (!held && entry && entry.firstSentAt === undefined) {
          v.outbox = v.outbox!.filter((o) => o.cid !== lastCid);
          v.ballotCids = v.ballotCids.filter((c) => c !== lastCid);
          if (v.keyByCid) delete v.keyByCid[lastCid];
          v.droppedCids = [...(v.droppedCids ?? []), lastCid];
          changed = true;
        } else {
          prev = lastCid;
          prevRecord = (held ?? entry?.record) as SignedObject<any> | undefined;
        }
      }
      const data: Record<string, any> = {
        type: 'anon-ballot', id: `${vb}|${v.ballotKey}`,
        voteKind: kind, voteId: id, ballotKey: v.ballotKey,
        signers: v.token.signers, aggSig: v.token.aggSig,
      };
      let key: string | undefined;
      if (v.withdraw) {
        data.withdrawn = true;
      } else if (v.sealed?.forChoiceRev === submittedRev) {
        // Precomputed at POST time (or an earlier unlocked tick) — the
        // locked path never sees `choice`.
        Object.assign(data, v.sealed.fields);
        key = v.keysByRev?.[submittedRev];
      } else if (locked) {
        // No sealed ciphertext for the current choiceRev — wait for
        // unlock (the vote POST or an unlocked tick computes it).
        if (changed) await dirty();
        return;
      } else {
        // Unlocked without a matching precomputed seal (panel unknown
        // at POST time, or a pre-ADR-076 doc) — compute and persist it
        // now so a later locked tick can still submit this rev.
        const holders: { accountId: string; devicePubKeys: string[] }[] = [];
        for (const hid of panel.shareholders) {
          // Wrap to EVERY live device and duty key of the holder — a
          // share is openable on any unrevoked device, locked or not.
          const pubs = await holderPubKeys(hid);
          holders.push({ accountId: hid, devicePubKeys: pubs });
        }
        const seal = sealChoice({
          voteKind: kind, voteId: id, ballotKey: v.ballotKey,
          choice: v.choice!, holders, t: panel.t,
        });
        v.sealed = { fields: seal.fields, forChoiceRev: submittedRev };
        v.keysByRev ??= {};
        v.keysByRev[submittedRev] = seal.key;
        Object.assign(data, seal.fields);
        key = seal.key;
        changed = true;
      }
      // M4b-4: sign + validate, then queue into the relay outbox — the
      // ballot must NOT be stored locally (a directly connected peer
      // would learn it came from this device). It is held only once it
      // comes back through normal sync after 2 hops.
      try {
        const signed = await hybridStorage.signAnon(
          data, v.ballotPrivKey, prev, undefined,
          prevRecord ? [prevRecord] : undefined);
        v.outbox ??= [];
        if (!v.outbox.some((o) => o.cid === signed.cid)) {
          v.outbox.push({ cid: signed.cid, record: signed, attempts: 0 });
        }
        v.ballotCids.push(signed.cid);
        if (key) {
          v.keyByCid[signed.cid] = key;
        } else if (!locked) {
          // Precomputed seal whose key lives in keysByRev — attach it
          // under the now-known cid too.
          const rk = v.keysByRev?.[submittedRev];
          if (rk) v.keyByCid[signed.cid] = rk;
        } else {
          // Locked send: the reveal key stays in v1 under the rev —
          // remember which rev this cid was sealed with so the next
          // unlocked tick can move it into keyByCid.
          v.sealedSends ??= [];
          v.sealedSends.push({ cid: signed.cid, rev: submittedRev });
        }
        v.pending = false;
        changed = true;
      } catch { /* engine retry (missing prerequisites) — next tick */ }
    }
  }
  // Unlocked bookkeeping: move reveal keys of ballots signed while
  // locked from keysByRev into keyByCid (revealTick reads keyByCid).
  if (!locked && v.sealedSends?.length) {
    for (const s of v.sealedSends) {
      const rk = v.keysByRev?.[s.rev];
      if (rk) (v.keyByCid ??= {})[s.cid] ??= rk;
    }
    v.sealedSends = [];
    changed = true;
  }
  if (changed) await dirty();
}

/**
 * M4b-4: drive the relay outbox. Each entry holds a signed record that
 * must NOT be stored or served by this node — it travels ≥2 relay hops
 * and is only held again once it arrives back through normal sync.
 * OWNER RULE: with fewer than 2 eligible hops nothing is sent.
 */
async function outboxTick(
  me: DutySigner, kind: 'poll' | 'election', id: string,
  v: VoterSecrets, now: number,
  updS: typeof updateVoteSecrets,
): Promise<void> {
  const { buildOnion } = await import('../../../lib/core/relay/onion');
  const { pickRoute, postOnion, relayRetryMs } = await import('../relay/client');
  const { countSent } = await import('../relay/pool');
  const { validateRecord } = await import('../../../lib/core/records/engine');
  let changed = false;
  let markNotCounted = false;
  // cids confirmed held locally → remove; cids this tick updated → merge
  // send fields. Entries added concurrently (a vote change or withdrawal
  // signed mid-tick) are neither — they must survive the merge.
  const done = new Set<string>();
  const touched = new Map<string, { firstSentAt?: number; lastSentAt?: number; lastTriedAt?: number; attempts: number; lastCheckedAt?: number }>();
  for (const entry of v.outbox ?? []) {
    // Held locally → it came back through sync; the relay did its job.
    if (await serverView.getByCid(entry.cid).catch(() => undefined)) {
      done.add(entry.cid); changed = true; continue;
    }
    // lastTriedAt throttles refused sends; lastSentAt is the fallback
    // for entries written before the field existed.
    const lastTry = entry.lastTriedAt ?? entry.lastSentAt;
    const due = lastTry === undefined || elapsedSince(now, lastTry) > relayRetryMs();
    // Dead on arrival: validate before burning a send — a non-retryable
    // verdict can never flip, so the record could only be re-relayed
    // forever. Retryable misses (a chained parent not yet landed, a
    // missing panel key) stay queued. Runs before pickRoute so a dead
    // entry leaves even with no relays in range, throttled to once per
    // window (the verdict can only flip when more records land).
    const checkDue = entry.lastCheckedAt === undefined ||
      elapsedSince(now, entry.lastCheckedAt) > relayRetryMs();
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
        done.add(entry.cid);
        if (entry.cid === v.ballotCids[v.ballotCids.length - 1]) {
          markNotCounted = true;
        }
        continue;
      }
    }
    if (!due) continue;
    // Own-account devices (current + revoked) can never be a hop — the
    // same owner holding two legs would re-link the vote. Their bound
    // duty dids are out for the same reason (ADR 076).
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
        firstSentAt: entry.firstSentAt,
        lastSentAt: entry.lastSentAt,
        lastTriedAt: entry.lastTriedAt,
        attempts: entry.attempts,
        lastCheckedAt: entry.lastCheckedAt,
      });
      changed = true;
    } catch { /* nothing reached the wire — retry next tick */ }
  }
  if (!changed) return;
  await updS(kind, id, (cur) => {
    if (!cur.voter) return cur;
    cur.voter.outbox = (cur.voter.outbox ?? []).filter((e) => !done.has(e.cid));
    for (const e of cur.voter.outbox) {
      const t = touched.get(e.cid);
      if (t) {
        e.firstSentAt = t.firstSentAt; e.lastSentAt = t.lastSentAt;
        e.lastTriedAt = t.lastTriedAt; e.attempts = t.attempts;
        e.lastCheckedAt = t.lastCheckedAt ?? e.lastCheckedAt;
      }
    }
    // The latest ballot was permanently rejected — it can never count.
    // (An older superseded version dropping is bookkeeping only.)
    if (markNotCounted) cur.voter.notCounted = true;
    return cur;
  });
}

async function revealTick(
  me: DutySigner, kind: 'poll' | 'election', id: string,
  v: VoterSecrets, now: number,
): Promise<void> {
  const vb = base(kind, id);
  // Latest non-withdrawn version of my ballot.
  let target: string | undefined;
  for (const cid of [...v.ballotCids].reverse()) {
    const rec = await serverView.getByCid(cid).catch(() => undefined);
    if (!rec) continue;
    const head = await serverView.head('anon-ballot', rec.data.id).catch(() => undefined);
    if (head && head.data.withdrawn !== true) { target = cid; }
    break;
  }
  if (!target) return;
  if (v.revealAfter === undefined) {
    const stored = await updateVoteSecrets(kind, id, (cur) => {
      if (cur.voter) cur.voter.revealAfter ??= now + rand(anonDelayMs());
      return cur;
    });
    v.revealAfter = stored.voter?.revealAfter;
  }
  if (v.revealAfter === undefined) return;
  if (now < v.revealAfter) return;
  const key = v.keyByCid[target];
  if (typeof key !== 'string') return;
  // Private community: a plaintext `key` would hand every open-sync peer
  // the ballot unlock — seal it under the community content key instead
  // (the engine rejects plaintext reveals on private-community votes).
  let keyField: { key: string } | { sealedKey: ReturnType<typeof sealRevealKey> };
  const parent = await serverView.head(kind, id).catch(() => undefined);
  const communityId = parent?.data?.communityId as string | undefined;
  const community = communityId
    ? await serverView.head('community', communityId).catch(() => undefined)
    : undefined;
  if (community?.data?.visibility === 'private') {
    const keyHead = await communityKeyHead(serverView, communityId!).catch(() => undefined);
    const contentKey = keyHead
      ? await contentKeyFor(serverView, communityId!, keyHead.data.epoch).catch(() => null)
      : null;
    if (!keyHead || !contentKey) return; // content key not held yet — retry
    keyField = { sealedKey: sealRevealKey({
      contentKeyHex: contentKey, epoch: keyHead.data.epoch,
      voteKind: kind, voteId: id, ballotCid: target, key,
    }) };
  } else {
    keyField = { key };
  }
  try {
    // M4b-4: reveals relay like ballots — the open-sync peer must not
    // learn this device published the unlock either.
    const signed = await hybridStorage.signAnon({
      type: 'anon-reveal', id: `${vb}|${target}`,
      voteKind: kind, voteId: id, ballotKey: v.ballotKey,
      ballotCid: target, ...keyField,
    }, v.ballotPrivKey);
    await updateVoteSecrets(kind, id, (cur) => {
      if (cur.voter) {
        cur.voter.revealedCid = target;
        cur.voter.outbox ??= [];
        if (!cur.voter.outbox.some((o) => o.cid === signed.cid)) {
          cur.voter.outbox.push({ cid: signed.cid, record: signed, attempts: 0 });
        }
      }
      return cur;
    });
  } catch { /* retry next tick */ }
}

async function shareholderTick(
  me: DutySigner, kind: 'poll' | 'election', id: string,
  communityId: string | undefined, shareholders: string[], vb: string,
): Promise<void> {
  const heads = await serverView.heads('anon-ballot',
    (d) => base(d.voteKind, d.voteId) === vb);
  // Shares wrap to device AND duty pubkeys — try the signer first (it
  // IS the duty key while locked), then the other key kind.
  const altKey = me.duty
    ? getUnlocked()?.device.privateKey
    : (await getDutyKey().catch(() => null))?.privateKey;
  const mine: { ballotCid: string; x: number; y: string }[] = [];
  for (const b of heads) {
    const d = b.data;
    if (d.withdrawn === true) continue;
    const share = (d.shares ?? []).find((s: any) => s.holder === me.accountId);
    if (!share) continue;
    const opened = openShare(share, me.accountId, me.privateKey) ??
      (altKey ? openShare(share, me.accountId, altKey) : null);
    if (opened) mine.push({ ballotCid: b.cid, ...opened });
  }
  if (!mine.length) return;
  const shareId = `${vb}|${me.accountId}`;
  const head = await serverView.head('tally-share', shareId);
  const have = new Set((head?.data.shares ?? []).map((s: any) => s.ballotCid));
  const added = mine.filter((m) => !have.has(m.ballotCid));
  if (!added.length) return;
  try {
    await dutyWrite(me, {
      type: 'tally-share', id: shareId,
      voteKind: kind, voteId: id,
      shares: [...(head?.data.shares ?? []), ...added],
    }, { previousCid: head?.cid });
  } catch { /* next tick */ }
}

/** e. One batched community-log entry per community for OTHER nodes'
 *  held anon records past their per-record delay. */
async function logOthers(
  me: DutySigner, votes: { kind: 'poll' | 'election'; id: string; communityId?: string }[],
  now: number,
): Promise<void> {
  const byCommunity = new Map<string, Set<string>>();
  const mineCids = new Set<string>();
  for (const vote of votes) {
    const s = await getVoteSecrets(vote.kind, vote.id).catch(() => null);
    for (const c of s?.voter?.ballotCids ?? []) mineCids.add(c);
    if (s?.voter?.revealedCid) mineCids.add(s.voter.revealedCid);
    for (const type of ['anon-ballot', 'anon-reveal'] as const) {
      const heads = await serverView.heads(type,
        (d) => d.voteKind === vote.kind && d.voteId === vote.id);
      for (const h of heads) {
        if (mineCids.has(h.cid)) continue;
        // A reveal FOR my ballot is mine even though its cid differs —
        // revealedCid stores the ballot cid it unlocks.
        if (type === 'anon-reveal' && mineCids.has(h.data.ballotCid)) continue;
        if (!vote.communityId) continue;
        const delay = stableDelay(me.accountId, h.cid, anonLogDelayMs());
        if (now - (h.timestamp ?? 0) < delay) continue;
        let set = byCommunity.get(vote.communityId);
        if (!set) byCommunity.set(vote.communityId, (set = new Set()));
        set.add(h.cid);
      }
    }
  }
  for (const [communityId, cids] of byCommunity) {
    if (!(await isMember(serverView, communityId, me.accountId).catch(() => false))) continue;
    const entries = await logEntries(serverView, communityId);
    const logged = new Set(entries.flatMap((e) => e.data.recordsCids ?? []));
    const todo = [...cids].filter((c) => !logged.has(c)).slice(0, 50);
    if (!todo.length) continue;
    try {
      await appendCommunityLogBatch(communityId, todo, me.accountId);
    } catch { /* next tick */ }
  }
}

/**
 * Governance 5b: non-classic communities decide proposals through
 * deterministic stage polls. Each tick, devices that may write the next
 * due poll do so — the author's device writes consent polls, any
 * member's device writes objection/final votes. The deterministic id
 * means the earliest valid write wins; a raced write fails harmlessly.
 */
async function decisionFlowTick(me: DutySigner, now: number): Promise<void> {
  const proposals = await serverView.heads('proposal',
    (d) => typeof d.communityId === 'string' && !d.ruleChange && d.status !== 'archived');
  for (const p of proposals) {
    const pd = p.data;
    try {
      const due = await dueDecisionPoll(serverView, pd.id, now);
      if (!due) continue;
      if (due.writtenBy === 'author' ? due.authorId !== me.accountId
          : !(await isMember(serverView, pd.communityId, me.accountId))) continue;
      const rules = await proposalRules(serverView, pd, now);
      const eligible = await stageEligible(serverView, pd.communityId, due.eligibleAtMs ?? now);
      await dutyWrite(me, {
        type: 'poll', id: due.id,
        title: due.title,
        pollType: due.pollType,
        stage: due.stage,
        ...(due.proposalRevision !== undefined ? { proposalRevision: due.proposalRevision } : {}),
        status: 'PUBLISHED',
        isPublic: true, isAnonymous: true, anonymous: true,
        startDate: new Date(now).toISOString(),
        endDate: new Date(due.endMs).toISOString(),
        minSelections: 1,
        maxSelections: due.stage === 'choice' ? due.options.length : 1,
        communityId: pd.communityId, proposalId: pd.id,
        eligibleVoterIds: eligible, eligibleVoterCount: eligible.length,
        ruleSnapshot: rules,
        options: due.stage === 'choice'
          ? choicePollOptions(due.id, due.options)
          : stagePollOptions(due.id, due.options),
        ownerId: me.accountId, createdById: me.accountId,
        finality: 'sealed',
      });
    } catch { /* a peer's valid version may win the id — next tick rechecks */ }
  }
  // 5d: removal votes and rules-run elections are duty work too — any
  // member's device (or its duty key) may write the deterministic poll.
  const communities = await serverView.heads('community');
  for (const c of communities) {
    const communityId = c.data.id;
    try {
      if (!(await isMember(serverView, communityId, me.accountId))) continue;
      const rules = await effectiveRules(serverView, communityId, now);
      for (const due of await dueRolePolls(serverView, communityId, now)) {
        try {
          const eligible = await stageEligible(serverView, communityId, now);
          await dutyWrite(me, {
            type: 'poll', id: due.id,
            title: due.title,
            pollType: due.pollType,
            stage: due.stage,
            status: 'PUBLISHED',
            isPublic: true, isAnonymous: true, anonymous: true,
            startDate: new Date(now).toISOString(),
            endDate: new Date(due.endMs).toISOString(),
            minSelections: 1,
            maxSelections: due.pollType === 'RANKED_CHOICE' ? due.options.length : 1,
            communityId, proposalId: due.proposalId,
            eligibleVoterIds: eligible, eligibleVoterCount: eligible.length,
            ruleSnapshot: rules,
            options: due.options,
            ownerId: me.accountId, createdById: me.accountId,
            finality: 'sealed',
          });
        } catch { /* another member's version won the id */ }
      }
    } catch { /* next community */ }
  }
}

/**
 * ADR 076: precompute the sealed ballot fields for the voter's current
 * choiceRev — the ciphertext lands in the duty (v2) doc, the reveal key
 * in the account (v1) doc under keysByRev. A LOCKED tick can then sign
 * and relay the anon-ballot without ever seeing the choice. No-op when
 * the panel isn't known yet (an unlocked voterTick computes it there).
 * Unlocked only — reads/writes the merged docs.
 */
export async function ensureSealedBallot(
  kind: 'poll' | 'election', id: string,
): Promise<void> {
  if (!secretsUnlocked()) return;
  const s = await getVoteSecrets(kind, id);
  const v = s?.voter;
  if (!v?.pending || v.withdraw || !v.choice) return;
  const rev = v.choiceRev ?? 0;
  if (v.sealed?.forChoiceRev === rev) return;
  const panel = await votePanel(serverView, kind, id).catch(() => null);
  if (!panel) return;
  const holders: { accountId: string; devicePubKeys: string[] }[] = [];
  for (const hid of panel.shareholders) {
    holders.push({ accountId: hid, devicePubKeys: await holderPubKeys(hid) });
  }
  const seal = sealChoice({
    voteKind: kind, voteId: id, ballotKey: v.ballotKey,
    choice: v.choice, holders, t: panel.t,
  });
  await updateVoteSecrets(kind, id, (cur) => {
    const cv = cur.voter;
    if (cv && cv.ballotKey === v.ballotKey && (cv.choiceRev ?? 0) === rev) {
      cv.sealed = { fields: seal.fields, forChoiceRev: rev };
      cv.keysByRev ??= {};
      cv.keysByRev[rev] = seal.key;
    }
    return cur;
  });
}

const dutyRuns = serialRunner();
// Jest: jest.setup.js awaits this after each test file, so a duty run kicked
// by a route (`void runVotingDuty()`) cannot outlive its file and log
// after teardown (CI failed "Cannot log after tests are done").
if (process.env.JEST_WORKER_ID) {
  (globalThis as { __demosDutyIdle?: () => Promise<void> }).__demosDutyIdle = () => dutyRuns.idle();
}

export async function runVotingDuty(now?: number): Promise<void> {
  // Coalesce concurrent ticks — the route kicks a run while the
  // interval (or a test) may already be inside one; two overlapping
  // runs race secrets read-modify-write and store immutable clashes.
  // The signer is captured NOW: a deferred trailing run must act as
  // the caller's identity, not whatever device is active when the
  // previous run drains (multi-account tests swap the test signer).
  // A requested tick during a run schedules one trailing pass per
  // identity — state changed while the first was in flight — and never
  // more (serialRunner); "now" is read when the run starts.
  const me = await dutySigner();
  if (!me) return;
  return dutyRuns(me.accountId, () => runVotingDutyInner(me, now ?? Date.now()));
}

async function runVotingDutyInner(me: DutySigner, now: number): Promise<void> {
  try {
    // ADR 076: unlocked (v1+v2 readable) OR a duty key with its v2 doc —
    // panel duty, sealing, tallying and the locked voter path run on
    // the duty doc alone.
    if (!secretsUnlocked() && !(await dutySecretsAvailable())) return;
    // First unlocked session after 0.1.6: bind this device's duty key
    // on the record layer so peers can authorize duty-signed records.
    if (secretsUnlocked()) await ensureDutyKeyPublished();
    const polls = await serverView.heads('poll', (d) => d.anonymous === true);
    const elections = await serverView.heads('election', (d) => d.anonymous === true);
  const votes: { kind: 'poll' | 'election'; id: string; communityId?: string }[] = [];
  for (const h of [...polls.map((h) => ({ h, kind: 'poll' as const })),
    ...elections.map((h) => ({ h, kind: 'election' as const }))]) {
    votes.push({ kind: h.kind, id: h.h.data.id, communityId: h.h.data.communityId });
    try {
      await dutyForVote(me, h.kind, h.h.data.id, now);
    } catch (e) {
      // SecretsUnreadable → skip this vote's tick, never touch the file.
      if ((e as Error)?.message !== 'secrets-unreadable') throw e;
    }
  }
  // Community-log batches stay device-signed (verification, not
  // counting — countedBallots doesn't depend on them) → unlocked only.
  if (secretsUnlocked()) await logOthers(me, votes, now);
  try {
    await decisionFlowTick(me, now);
  } catch (e) {
    if ((e as Error)?.message !== 'secrets-unreadable') {
      console.warn('[duty] decision-flow tick failed:', (e as Error)?.message);
    }
  }
  // ADR 046: global-poll secret custody + relay outbox ride the same
  // unlocked tick.
  try {
    const { runGpollDuty } = await import('../gpolls/duty');
    await runGpollDuty(me, now);
  } catch (e) {
    if ((e as Error)?.message !== 'secrets-unreadable') {
      console.warn('[duty] gpoll tick failed:', (e as Error)?.message);
    }
  }
  } catch (e) {
    console.warn('[duty] tick failed:', (e as Error)?.stack ?? e);
  }
}

/** Start the duty interval alongside the pull loop — server-side only,
 *  unref'd, no-op while the device stays locked. */
export function startVotingDuty(): void {
  const every = env('DEMOS_VOTE_DUTY_MS', 60_000);
  const timer = setInterval(() => {
    runVotingDuty().catch((e) =>
      console.warn('[voting-duty]', (e as Error)?.message));
  }, every);
  (timer as { unref?: () => void }).unref?.();
}

