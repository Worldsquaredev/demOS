/**
 * Engine-facing types for the shared record validator.
 * A ReplicaView is the only state the engine sees — every rule is
 * evaluated purely over the records the view holds.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { SigchainState } from '../identity/types';

export interface ReplicaView {
  getByCid(cid: string): Promise<SignedObject<any> | undefined>;
  /** every stored version of a logical record */
  versions(type: string, id: string): Promise<SignedObject<any>[]>;
  /** resolved current version (see heads.ts) */
  head(type: string, id: string): Promise<SignedObject<any> | undefined>;
  /** current versions of every record of a type, optional data filter */
  heads(type: string, filter?: (d: any) => boolean): Promise<SignedObject<any>[]>;
  /** Resolved token requests from this voter, including requests held from an earlier panel. */
  tokenRequestHeads?(voterId: string): Promise<SignedObject<any>[]>;
  /** throws SigchainError('no-genesis') if the account is unknown */
  sigchain(accountId: string): Promise<SigchainState>;
  /** ALL versions (not just heads) authored by an account — used for
   *  rate limits. Optional: implementations that can't answer fall
   *  back to head-counting. */
  byAuthor?(authorId: string, since?: number): Promise<SignedObject<any>[]>;
  /** Every stored version of every record of a type, grouped by id, in
   *  one call. Optional (T-018): historicalView uses it to resolve heads
   *  at a past time in one pass instead of one versions() call per id.
   *  The returned map and arrays are shared: callers must not mutate. */
  versionsByType?(type: string): Promise<ReadonlyMap<string, readonly SignedObject<any>[]>>;
}

export type Verdict =
  | { ok: true }
  | { ok: false; reason: string; retry?: boolean };

/** Records the engine knows how to validate. Anything else → unknown-type. */
export type RecordType =
  | 'profile' | 'community' | 'membership' | 'invite'
  | 'proposal' | 'collaboration' | 'second'
  | 'proposalVersion' | 'proposalSignature' | 'proposal-attachment'
  | 'poll' | 'ballot'
  | 'election' | 'candidacy' | 'candidacy-approval' | 'election-ballot'
  | 'comment' | 'like' | 'share' | 'report'
  | 'document' | 'event' | 'institution'
  | 'submission' | 'submission-vote' | 'submission-second'
  | 'tag' | 'sigchain-link' | 'node-note'
  | 'community-log-entry' | 'log-checkpoint'
  | 'community-key' | 'private-envelope'
  | 'panel-key' | 'token-request' | 'token-issue'
  | 'anon-ballot' | 'anon-reveal' | 'tally-share'
  | 'decision-close' | 'tally-seal'
  | 'duty-key'
  | 'argument' | 'challenge' | 'challenge-support' | 'follow-through'
  | 'role-volunteer' | 'draw-response' | 'resignation' | 'role-report'
  | 'nomination' | 'nomination-response' | 'candidate-statement'
  | 'candidate-question' | 'candidate-answer'
  | 'pin' | 'selection-open'
  | 'real-name'
  | 'poll-key' | 'gpoll-answer'
  | 'content-purge';

/** Gamification / legacy types — rejected outright in alpha. */
export const REJECTED_TYPES = new Set([
  'userGoal', 'badgeAward', 'proposalView', 'impactScoreHistory',
  'activityLog', 'xp', 'streak', 'vote', 'user',
  'passwordResetToken', 'verificationToken',
  'identityVerification', 'verification-document', 'verification-request',
  'verification-response', 'verification-credential', 'recovery-setup',
  'wallet-did-mapping', 'did-document', 'userKey', 'activity',
]);
