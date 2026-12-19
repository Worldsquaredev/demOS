// Shared read-side filtering for record serving. Used by the
// peer-authenticated sync route (/api/storage/sync) and by the
// unauthenticated public read route (/api/public/sync, M8a). Everything
// here is strictly read-only; nothing writes.
import hybridStorage from '@/lib/hybrid-storage';
import type { SignedObject } from '@/lib/hybrid-storage';
import { serverView } from '@/lib/records/server-view';
import { communityIdOf } from '../../lib/core/records/logchain';
import { purgedCids } from '../../lib/core/records/purge';

// Object types that must never leave this node over peer sync: they
// carry credentials, bearer tokens, identity documents, key material,
// or account records that node-level trust does not entitle a peer to.
export const SYNC_EXCLUDED_TYPES = new Set([
  // Profiles DO sync — they carry no credentials under device accounts and
  // peers need them for member names (M1b review). Credential content is
  // still caught by the field scan below.
  'passwordResetToken',
  'verificationToken',
  'identityVerification',
  'identity-verification',
  'verification-request',
  'verification-document',
  'verification-credential',
  'pgpKey',
  'did-document',
  'wallet-did-mapping',
  'recovery-setup',
  'credentials',
  'email',
  'password',
  'private',
]);

// Field names (lowercase) that mark an object as credential-bearing no
// matter its declared type — defense in depth for unlisted types.
const SENSITIVE_FIELD = /^(passwordhash|password|privatekey|secret|seedphrase|mnemonic|credentials|email)$/;

const containsSensitiveField = (value: unknown, depth = 0): boolean => {
  if (depth > 6 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(v => containsSensitiveField(v, depth + 1));
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_FIELD.test(key.toLowerCase())) return true;
    if (containsSensitiveField(v, depth + 1)) return true;
  }
  return false;
};

/** Objects eligible for peer transfer: not an excluded type and no
    credential-bearing fields anywhere in the payload. */
export const isSyncable = (obj: SignedObject<unknown>): boolean => {
  const data = obj?.data as { type?: string } | undefined;
  if (!data || (data.type && SYNC_EXCLUDED_TYPES.has(data.type))) return false;
  return !containsSensitiveField(data);
};

/**
 * ADR 035: open sync serves PUBLIC content only. A record belongs to a
 * private community when its own communityId, its community record, or
 * a resolvable parent (ballot→poll, second→proposal, comment→parent/
 * target, candidacy→election, log entry→community, …) names a community
 * whose head carries visibility 'private'. Visibility is immutable
 * (engine validator), so the head lookup is decisive.
 */
const privateCache = new Map<string, boolean>();
const isPrivateCommunity = async (communityId: string): Promise<boolean> => {
  let v = privateCache.get(communityId);
  if (v === undefined) {
    const head = await serverView.head('community', communityId).catch(() => undefined);
    v = head?.data?.visibility === 'private';
    privateCache.set(communityId, v);
  }
  return v;
};

const recordCommunityId = async (data: any, depth = 0): Promise<string | undefined> => {
  if (depth > 4 || !data || typeof data !== 'object') return undefined;
  const direct = await communityIdOf(serverView, data).catch(() => undefined);
  if (direct) return direct;
  // Comment replies chain via parentId → parent comment → its target.
  if (typeof data.parentId === 'string' && data.parentId) {
    const parentType = typeof data.parentType === 'string' ? data.parentType : 'comment';
    const parent = await serverView.head(parentType, data.parentId).catch(() => undefined);
    if (parent?.data) return recordCommunityId(parent.data, depth + 1);
  }
  return undefined;
};

// M3c/D39: ciphertext and the metadata spine of a private community are
// served openly to any authenticated peer — group existence, membership
// (already disclosed in community-key wraps) and log timing are the
// accepted metadata leak. Everything else scoped to a private community
// stays filtered (and, going forward, exists only as sealed envelopes).
const OPEN_METADATA_TYPES = new Set([
  'community',
  'community-key',
  'private-envelope',
  'membership',
  'invite',
  'community-log-entry',
  'log-checkpoint',
  // M4b: ballot-key records are sealed NOWHERE (envelopes are
  // account-signed) yet are safe to serve openly — by construction they
  // carry no account authorship and their choice stays ciphertext until
  // reveal. Withholding them under open sync strands anonymous ballots
  // on the voter's node inside private communities.
  'anon-ballot',
  'anon-reveal',
]);

export const isPrivateRecord = async (obj: SignedObject<unknown>): Promise<boolean> => {
  const type = (obj?.data as { type?: string } | undefined)?.type;
  if (type && OPEN_METADATA_TYPES.has(type)) return false;
  const communityId = await recordCommunityId(obj?.data);
  return communityId ? isPrivateCommunity(communityId) : false;
};

export interface ServedPage {
  data: SignedObject<unknown>[];
  nextSeq: number;
  headSeq: number;
  storeId: string;
  nodeTime: number;
  count: number;
}

/**
 * One page of servable records in receive order. `trusted` mirrors the
 * sync route's allowlist semantics: trusted peers see private-community
 * records; anyone else (open sync, anonymous public reads) does not.
 * Purged CIDs are refused to everyone (M6d).
 */
export async function servablePage(opts: {
  type?: string;
  afterSeq?: number;
  limit?: number;
  trusted: boolean;
}): Promise<ServedPage> {
  const { type, trusted } = opts;
  const afterSeq = Number.isFinite(opts.afterSeq) ? Number(opts.afterSeq) : 0;
  const limit = Math.min(opts.limit ?? 500, 1000);

  // Raw store page in receive order — the facade's decrypt overlay is
  // for local member reads; projections (envelope signature over inner
  // data) must never be served as if they were stored objects. The
  // cursor advances on RAW records: a filtered record still counts.
  const page = await hybridStorage._impl.listSince(afterSeq, limit);
  // `recvSeq` rides along per record so the puller can floor its
  // persisted cursor at the lowest record it could only retry.
  const bySeq = page.records.map((o, i) => ({ ...o, recvSeq: page.seqs[i] }));

  const syncable = bySeq
    .filter(r => (type ? (r.data as { type?: string })?.type === type : true))
    .filter(isSyncable);
  // Open mode (ADR 035): non-allowlisted peers — and anonymous public
  // readers — never receive records belonging to private communities.
  const visible: typeof syncable = [];
  for (const r of syncable) {
    if (!trusted && (await isPrivateRecord(r))) continue;
    visible.push(r);
  }
  // M6d (ADR 024/043): refuse on serve — records this node's own
  // account purged are never handed out, to anyone. Purge records
  // themselves still sync: the fingerprint is how other nodes learn,
  // never a channel for the content.
  const purged = await purgedCids(serverView, hybridStorage.nodeAccountId());
  const served = purged.size ? visible.filter((r) => !purged.has(r.cid)) : visible;
  return {
    data: served,
    nextSeq: page.nextSeq,
    headSeq: await hybridStorage._impl.headSeq(),
    storeId: await hybridStorage._impl.storeId(),
    nodeTime: Date.now(),
    count: served.length,
  };
}
