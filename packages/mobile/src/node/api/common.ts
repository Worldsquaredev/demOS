/**
 * M5a product data layer — shared helpers. Reads go through the node's
 * overlay view (nodeView): members holding a community content key see
 * sealed records as projections; a locked device or a non-member sees
 * only what is plaintext. Nothing here fabricates data — every list is
 * built from records the node actually holds.
 */
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import type { ReplicaView } from '../../vendor/core/records/types';
import { isMember, profileName as sharedProfileName } from '../../vendor/core/records/views';
import { nodeView } from '../node-view';
import { getUnlocked } from '../account';

/** RFC-4122 v4 id — same shape the web routes mint with uuidv4(). */
export function uuid(): string {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type ApiErrorCode =
  | 'not-found' | 'members-only' | 'device-locked' | 'invalid' | 'name-taken' | 'rejected'
  | 'no-ballot' | 'not-eligible' | 'voting-closed';

/** Typed failure the screens map to plain-language copy. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  /** Engine rejection reason (code 'rejected') or validation detail. */
  readonly reason?: string;
  readonly existing?: { id: string; name: string };
  constructor(code: ApiErrorCode, reason?: string, existing?: { id: string; name: string }) {
    super(reason ? `${code}: ${reason}` : code);
    this.name = 'ApiError';
    this.code = code;
    this.reason = reason;
    this.existing = existing;
  }
}

export const view = (): ReplicaView => nodeView();

/** The unlocked account id, or null while the device is locked. */
export const me = (): string | null => getUnlocked()?.accountId ?? null;

/** Display name from the account's own `profile` record, if this node
 *  holds one — never invented. Shared implementation in
 *  lib/core/records/views (vendored). */
export function profileName(v: ReplicaView, accountId?: string | null): Promise<string | null> {
  return sharedProfileName(v, accountId);
}

export async function memberOf(v: ReplicaView, communityId: string | undefined, accountId: string | null): Promise<boolean> {
  if (!communityId || !accountId) return false;
  return isMember(v, communityId, accountId).catch(() => false);
}

const ts = (iso?: string) => (iso ? Date.parse(iso) || 0 : 0);
export const byCreatedAsc = (a: { createdAt?: string }, b: { createdAt?: string }) =>
  ts(a.createdAt) - ts(b.createdAt);
export const byUpdatedDesc = (a: { updatedAt?: string | null }, b: { updatedAt?: string | null }) =>
  ts(b.updatedAt ?? undefined) - ts(a.updatedAt ?? undefined);
