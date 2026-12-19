/** Deterministic panel draw (ADR 037): sort de-duplicated eligible members by
 * sha256(`${seed}|${id}`) ascending — verifiable by any node holding the
 * electorate and the seed.
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

export function drawOrder(seed: string, eligible: string[]): string[] {
  const uniq = [...new Set(eligible)];
  return uniq
    .map((id) => ({ id, k: bytesToHex(sha256(utf8ToBytes(`${seed}|${id}`))) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.id < b.id ? -1 : 1))
    .map((e) => e.id);
}
