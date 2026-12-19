/**
 * ADR 077 / 080: the one-time purge on the first 0.1.6 start. Every device
 * drops the listed test data, the retired country groups and global poll
 * answers from before the restart from its own store, once per list
 * version and cutoff (a marker records the run), and logs a count.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import { removedReason, REMOVAL_LIST_VERSION } from './removed';
import { isPreResetAnswer, GPOLL_RESET_AT } from '../gpolls';

export interface RemovalPurgeMarker { list: number; resetAt: number; count: number; at: number }

export const shouldPurge = (obj: SignedObject<any> | null | undefined): boolean =>
  !!obj && (!!removedReason(obj) || isPreResetAnswer(obj));

/** True when this device has not purged for the current list and cutoff. */
export function removalPurgeDue(marker: Partial<RemovalPurgeMarker> | null | undefined): boolean {
  return marker?.list !== REMOVAL_LIST_VERSION || marker?.resetAt !== GPOLL_RESET_AT;
}

/** Deletes every matching record; returns the marker to store. Safe to
 *  run again: a second pass finds nothing. */
export async function purgeRemoved(
  all: () => Promise<SignedObject<any>[]>,
  remove: (cid: string) => Promise<unknown>,
  now = Date.now(),
): Promise<RemovalPurgeMarker> {
  let count = 0;
  for (const obj of await all()) {
    if (!shouldPurge(obj)) continue;
    await remove(obj.cid);
    count++;
  }
  return { list: REMOVAL_LIST_VERSION, resetAt: GPOLL_RESET_AT, count, at: now };
}
