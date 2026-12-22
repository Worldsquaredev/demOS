/** @jest-environment node */
/** ADR 077 / 080 on the desktop node: refused on ingest, purged once at start. */
import fs from 'node:fs';
import path from 'node:path';
import hybridStorage from './hybrid-storage';
import { CryptoUtilsViem } from '../../lib/hybrid/crypto';
import { mkTestAccount } from '../test-utils/accounts';
import { GPOLL_RESET_AT } from '../../lib/core/gpolls';
import { REMOVAL_LIST_VERSION } from '../../lib/core/records/removed';

const FIXTURE_C = 'did:demos:ec3a987aafe7f07350a43a4328f64e6792ead6daf43f2b03efa0204232e281de';

async function signed(data: Record<string, unknown>, timestamp = Date.now()) {
  const acct = await mkTestAccount(`rp-${Math.random()}`);
  const toSign = { data: { chainSeq: 0, authorId: acct.accountId, ...data }, publicKey: acct.device.address, timestamp, vectorClock: {}, previousCid: undefined };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  return { ...toSign, cid, signature: await CryptoUtilsViem.signData({ ...toSign, cid }, acct.device.privateKey) } as any;
}
const marker = () => path.join(process.env.DEMOS_DATA_DIR!, 'removal-purge.json');

it('refuses listed test data and retired country groups on ingest, terminally', async () => {
  const fixture = await signed({ type: 'pullNote', id: 'rp-1', accountId: FIXTURE_C });
  expect(await hybridStorage.ingest(fixture)).toBe('purged');
  const geo = await signed({ type: 'pullNote', id: 'rp-2', communityId: 'geo:country:chile' });
  expect(await hybridStorage.ingest(geo)).toBe('purged');
  const old = await signed({ type: 'gpoll-answer', id: 'x', pollId: 'gpoll-01' }, GPOLL_RESET_AT - 1);
  expect(await hybridStorage.ingest(old)).toBe('purged');
});

it('purges matching records once, keeps everything else, and writes the marker', async () => {
  const impl = (hybridStorage as any)._impl;
  const fixture = await signed({ type: 'pullNote', id: 'rp-3', accountId: FIXTURE_C });
  const geo = await signed({ type: 'community', id: 'geo:country:peru' });
  const keep = await signed({ type: 'pullNote', id: 'rp-keep' });
  for (const o of [fixture, geo, keep]) await impl.put(o);
  fs.rmSync(marker(), { force: true });
  const first = await hybridStorage._runRemovalPurge();
  expect(first?.count).toBeGreaterThanOrEqual(2);
  expect(await hybridStorage.get(fixture.cid)).toBeUndefined();
  expect(await hybridStorage.get(geo.cid)).toBeUndefined();
  expect(await hybridStorage.get(keep.cid)).toBeTruthy();
  expect(JSON.parse(fs.readFileSync(marker(), 'utf8'))).toMatchObject({ list: REMOVAL_LIST_VERSION, resetAt: GPOLL_RESET_AT });
  expect(await hybridStorage._runRemovalPurge()).toBeNull(); // done for this list and cutoff
});
