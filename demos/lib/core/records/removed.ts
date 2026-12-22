/**
 * ADR 077 / ADR 080: the published removal list for 0.1.6. Test data that
 * reached real devices, and the retired built-in country groups, are
 * refused on ingest and local write and purged once from every store.
 * Nothing written by a genuine person is on this list.
 */
import type { SignedObject } from '../../hybrid/storage/types';

/** Lab and test accounts (every record they authored), plus the owner's
 *  retired duplicate account of 6 Dec 2026. */
export const REMOVED_ACCOUNTS: ReadonlySet<string> = new Set([
  'did:demos:8ab7822450692b1452f5eb1b5140056806afc2d041fbff1bbd1e7b68d6bcc709', // Fixture A
  'did:demos:b978cbe56636be648f090ac1a688a247e1851e36698ac13121549bf746ad77ad', // Fixture B
  'did:demos:ec3a987aafe7f07350a43a4328f64e6792ead6daf43f2b03efa0204232e281de', // Fixture C
  'did:demos:3f360f7ac8728780f42a608036c8162351b9cc5d63ad9f387763e7605daee3e6', // Synthetic Pixel Tester
  'did:demos:703ae900a21477b9f0fc58b20f95508fdcd6a53c22ab86c3d488096c31223c8e', // Synthetic Pixel Tester
  'did:demos:27b5d70ef870a486dec8e9dae2bea67618fb5b04c59a49eda7865433647687cf', // Lab
  'did:demos:8abb35038ceb5530241286bfba29cb85d24eeb09c49a5ff6f463bcdef03bd428', // Lab
  'did:demos:3e53b088566d5a2417caf62562e105dc9a6f1dc60908ac93b1054204fcbe820f', // owner's retired duplicate
]);

/** Records removed by id (and anything that references them). */
export const REMOVED_RECORD_IDS: ReadonlySet<string> = new Set([
  '2427aea0-8f93-488e-86af-c81163e055a6', // "[QA] Desktop smoke-test draft"
  '1d2e8073-2d24-47fe-9b5b-a219fd766a63', // owner's test group "zdsflvbSfb" (2026-12-21) and everything in it
]);
export const REMOVED_CIDS: ReadonlySet<string> = new Set([
  'bafkreiacytj6wl25qkqtqfmzpfiru6xcgptwtrpwvk5jkjunaew2vsse3y',
]);

/** Bumped whenever the list changes, so every device purges again. */
export const REMOVAL_LIST_VERSION = 2;

/** The retired built-in country groups (ADR 080). */
export function isRetiredGeoId(id: unknown): boolean {
  return typeof id === 'string' && /^geo:country:/.test(id);
}

const refersTo = (value: string, ids: ReadonlySet<string>): boolean => {
  if (ids.has(value)) return true;
  const head = value.split('|');
  return head.some((part) => ids.has(part));
};

// Free text never decides removal: a name or body that happens to read
// like an id is someone's words, not a reference.
const FREE_TEXT = new Set([
  'name', 'title', 'description', 'body', 'text', 'content', 'reason',
  'question', 'summary', 'statement', 'answer', 'note', 'message', 'label',
]);

/**
 * Why a record is on the removal list, or null. Looks at the record's own
 * cid and its top-level identifier fields: an author, account or subject on
 * the account list; an id on the record list or built from one
 * ("<id>|consent|1"); any country-group id.
 */
export function removedReason(
  obj: Pick<SignedObject<any>, 'cid' | 'data'> | null | undefined,
): 'removed-test-data' | 'removed-built-in' | null {
  if (!obj) return null;
  if (typeof obj.cid === 'string' && REMOVED_CIDS.has(obj.cid)) return 'removed-test-data';
  const d = obj.data;
  if (!d || typeof d !== 'object') return null;
  let builtIn = false;
  for (const [k, v] of Object.entries(d as Record<string, unknown>)) {
    if (typeof v !== 'string' || FREE_TEXT.has(k)) continue;
    if (refersTo(v, REMOVED_ACCOUNTS) || refersTo(v, REMOVED_RECORD_IDS)) return 'removed-test-data';
    if (isRetiredGeoId(v) || v.split('|').some(isRetiredGeoId)) builtIn = true;
  }
  return builtIn ? 'removed-built-in' : null;
}
