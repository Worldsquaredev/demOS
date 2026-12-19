/**
 * Which record types the shared engine enforces TODAY on local writes
 * and ingest. M2b-1 wires communities/membership/proposals (+profile/
 * entries they need). M2b-2 extends this set to polls/ballots/elections/
 * social/submissions; until then those types keep the legacy ingest
 * author-binding and are not engine-checked.
 */
export const ENGINE_ENFORCED_TYPES = new Set([
  'profile',
  'community',
  'membership',
  'invite',
  'proposal',
  'collaboration',
  'second',
  'proposalVersion',
  'proposalSignature',
  'proposal-attachment',
  // M2b-2: the remaining alpha record types.
  'poll',
  'ballot',
  'election',
  'candidacy',
  'candidacy-approval',
  'election-ballot',
  'comment',
  'like',
  'share',
  'report',
  'account-review', 'account-review-response', 'account-review-ballot',
  'account-appeal', 'account-removal',
  'document',
  'event',
  'institution',
  'submission',
  'submission-vote',
  'submission-second',
  'tag',
  // M3a: signed hash-chained community logs + peer witnesses.
  'community-log-entry',
  'log-checkpoint',
  // M3c: private-community key wraps + sealed envelopes (D39).
  'community-key',
  'private-envelope',
  // M4b: anonymous voting (ADR 037).
  'panel-key',
  'token-request',
  'token-issue',
  'anon-ballot',
  'anon-reveal',
  'tally-share',
  // 5b: early close + sealed finality.
  'decision-close',
  'tally-seal',
  // ADR 076: per-device duty keys (locked-device duty).
  'duty-key',
  // 5b H-J: arguments, challenges, follow-through.
  'argument',
  // 5c B-C: suggestions, responses, alternatives.
  'suggestion',
  'suggestion-response',
  'alternative',
  'challenge',
  'challenge-support',
  'follow-through',
  // 5d: roles, draws, rules-run elections, powers (governance.md 6.2).
  'role-volunteer',
  'draw-response',
  'resignation',
  'role-report',
  'nomination',
  'nomination-response',
  'candidate-statement',
  'candidate-question',
  'candidate-answer',
  'pin',
  'selection-open',
  // 5h: a member's real name inside one private community (envelope-sealed).
  'real-name',
  // ADR 046: built-in global polls (poll-key is account-authored;
  // gpoll-answer is ballot-key-signed — only the engine can judge it).
  'poll-key',
  'gpoll-answer',
  // M6d: per-node sovereign refuse/purge (ADR 024, ADR 043).
  'content-purge',
]);

/** Types whose docs carry an immutable ownerId (= creation author). */
export const OWNED_DOCS = new Set([
  'community', 'proposal', 'poll', 'election',
  'document', 'event', 'institution', 'submission',
]);

/** Jest-only escape hatch for legacy fixture suites: when JEST_WORKER_ID
 *  is set AND a suite opts in via test-utils/engine-opt-out, engine
 *  validation is skipped. Production can never reach this path —
 *  engine coverage lives in lib/core/records/engine.test.ts. */
export function engineOptedOut(): boolean {
  return (
    typeof process.env.JEST_WORKER_ID !== 'undefined' &&
    (globalThis as any).__demosEngineOptOut === true
  );
}

/** Thrown when the engine rejects a local write before persistence. */
export class RecordRejected extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Record rejected: ${reason}`);
    this.name = 'RecordRejected';
    this.reason = reason;
  }
}

/**
 * Test-env helper: routes that write enforced types need a did:demos
 * signer; suites that never provisioned a device account get one here.
 */
export async function ensureTestAccount(): Promise<string | null> {
  if (process.env.NODE_ENV !== 'test') return null;
  const { getUnlocked, createLocalAccount, unlock } = await import('../device/keystore');
  let u = getUnlocked();
  if (u) return u.accountId;
  const g = globalThis as any;
  if (!g.__demosTestAccountPin) {
    try {
      await createLocalAccount({ displayName: 'test', deviceLabel: 'test', pin: 'test-pin-1' });
    } catch {
      // An earlier suite created an account whose sigchain died with its
      // in-memory store — wipe the keystore and recreate so this store
      // gets a fresh genesis.
      const fs = await import('node:fs');
      const path = await import('node:path');
      const dir = process.env.DEMOS_DATA_DIR || '.data';
      for (const f of ['device-key.json', 'device-state.json', 'unlock-state.json', 'data-format.json']) {
        fs.rmSync(path.join(dir, f), { force: true });
      }
      await createLocalAccount({ displayName: 'test', deviceLabel: 'test', pin: 'test-pin-1' }).catch(() => {});
    }
    g.__demosTestAccountPin = 'test-pin-1';
  }
  await unlock(g.__demosTestAccountPin).catch(() => {});
  u = getUnlocked();
  if (!u) return null;
  // The account persists across suites but the in-memory store does not —
  // park the sigchain links in the data dir (next to the keystore files)
  // and re-store them into each suite's fresh store.
  const fs = await import('node:fs');
  const path = await import('node:path');
  const linkFile = path.join(process.env.DEMOS_DATA_DIR || '.data', 'test-sigchain.json');
  const hybridStorage = (await import('../hybrid-storage')).default;
  const { loadSigchain, invalidateSigchainCache } = await import('../device/keystore');
  try {
    await loadSigchain(u.accountId);
  } catch {
    try {
      const links = JSON.parse(fs.readFileSync(linkFile, 'utf8'));
      for (const l of links) await hybridStorage.put(l).catch(() => {});
      invalidateSigchainCache();
    } catch { /* no parked links */ }
  }
  // Park whatever links this store now holds for the next suite.
  try {
    const links = await hybridStorage.query({ type: 'sigchain-link' });
    if (links.length) {
      fs.mkdirSync(path.dirname(linkFile), { recursive: true });
      fs.writeFileSync(linkFile, JSON.stringify(links));
    }
  } catch { /* best effort */ }
  return u?.accountId ?? null;
}
