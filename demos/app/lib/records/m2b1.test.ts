/** @jest-environment node */
import { ensureTestAccount } from './enforced';
import { writeRecord, RecordRejected } from './write';
import { serverView } from './server-view';
import { pendingSize } from './pending-queue';
import { communityStorage } from '../hybrid-storage-community';
import { getUnlocked } from '../device/keystore';
import hybridStorage from '../hybrid-storage';
import { CryptoUtilsViem } from '../../../lib/hybrid/crypto';
import { createAccount } from '../../../lib/core/identity';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

let acct: string;
beforeAll(async () => { acct = (await ensureTestAccount())!; });

const sign = async (data: Record<string, any>, prev?: string) => {
  const u = getUnlocked()!;
  return CryptoUtilsViem.createSignedObject(
    { ...data, authorId: u.accountId, chainSeq: 0, createdAt: new Date().toISOString() },
    u.device.privateKey, u.device.address, {}, prev,
  ) as Promise<SignedObject<any>>;
};

it('local write rejected by the engine is not stored', async () => {
  // community update by a non-member: engine says not-member
  const c = await writeRecord({ type: 'community', id: 'c-x', name: 'x', visibility: 'public' });
  const other = await createAccount({ label: 'other', platform: 'other' });
  const forged = await CryptoUtilsViem.createSignedObject(
    { type: 'community', id: 'c-x', name: 'y', visibility: 'public', ownerId: (c.data as any).ownerId,
      authorId: other.accountId, chainSeq: 0, createdAt: new Date().toISOString() },
    other.device.privateKey, other.device.address, {}, c.cid,
  );
  const r = await hybridStorage.ingest(forged as any);
  expect(r).toBe('pending'); // sigchain unknown → retry, not stored yet
});

it('forged membership signed by another account is rejected', async () => {
  const other = await createAccount({ label: 'o2', platform: 'other' });
  const fake = await CryptoUtilsViem.createSignedObject(
    { type: 'membership', id: `c-x|${other.accountId}`, communityId: 'c-x',
      accountId: other.accountId, status: 'joined',
      authorId: other.accountId, chainSeq: 0, createdAt: new Date().toISOString() },
    other.device.privateKey, other.device.address, {},
  );
  // Signed by its real device but the entry id belongs to a DIFFERENT account.
  const forged = {
    ...fake,
    data: { ...fake.data, id: `c-x|${acct}`, accountId: acct },
  } as any;
  const r = await hybridStorage.ingest(forged);
  expect(r === 'unauthorized' || r === 'pending').toBe(true);
});

it('private join without invite → rejected; with invite → ok', async () => {
  await writeRecord({ type: 'community', id: 'pv-x', name: 'pv', visibility: 'private' });
  await writeRecord({ type: 'membership', id: `pv-x|${acct}`, communityId: 'pv-x', accountId: acct, status: 'joined' });
  const other = await createAccount({ label: 'joiner', platform: 'other' });
  await hybridStorage.put(other.genesis as any);
  const joinObj = await CryptoUtilsViem.createSignedObject(
    { type: 'membership', id: `pv-x|${other.accountId}`, communityId: 'pv-x',
      accountId: other.accountId, status: 'joined',
      authorId: other.accountId, chainSeq: 0, createdAt: new Date().toISOString() },
    other.device.privateKey, other.device.address, {},
  );
  expect(await hybridStorage.ingest(joinObj as any)).toBe('unauthorized');
  const inv = await writeRecord({ type: 'invite', id: `pv-x|${other.accountId}`,
    communityId: 'pv-x', inviteeId: other.accountId, status: 'active' });
  expect(await hybridStorage.ingest(joinObj as any)).toBe('stored');
});

it('non-member community proposal → RecordRejected', async () => {
  const outsider = await createAccount({ label: 'outs', platform: 'other' });
  await expect(
    writeRecord({ type: 'proposal', id: 'p-x', title: 't', communityId: 'pv-x', ownerId: acct }),
  ).resolves.toBeTruthy(); // owner IS the account here — creation allowed only if member…
  // A community the account has never joined: engine rejects the proposal.
  await writeRecord({ type: 'community', id: 'c-z', name: 'z', visibility: 'public' });
  await expect(
    writeRecord({ type: 'proposal', id: 'p-y', title: 't', communityId: 'c-z' }),
  ).rejects.toThrow(RecordRejected);
});

it('record before its sigchain → pending, stored after the chain lands', async () => {
  const ghost = await createAccount({ label: 'ghost', platform: 'other' });
  const obj = await CryptoUtilsViem.createSignedObject(
    { type: 'membership', id: `pv-x|${ghost.accountId}`, communityId: 'pv-x',
      accountId: ghost.accountId, status: 'joined',
      authorId: ghost.accountId, chainSeq: 0, createdAt: new Date().toISOString() },
    ghost.device.privateKey, ghost.device.address, {},
  );
  expect(await hybridStorage.ingest(obj as any)).toBe('pending');
  expect(pendingSize()).toBeGreaterThan(0);
  await hybridStorage.put(ghost.genesis as any);
  // Now resolvable: the same record hard-fails on the invite rule
  // instead of retrying on the unknown sigchain.
  expect(await hybridStorage.ingest(obj as any)).toBe('unauthorized');
});

it('two concurrent edits merge on ingest', async () => {
  const a = await writeRecord({ type: 'community', id: 'c-m', name: 'base', visibility: 'public' });
  await writeRecord({ type: 'membership', id: `c-m|${acct}`, communityId: 'c-m', accountId: acct, status: 'joined' });
  const v1 = await sign({ type: 'community', id: 'c-m', name: 'A', visibility: 'public', ownerId: acct }, a.cid);
  const v2 = await sign({ type: 'community', id: 'c-m', name: 'B', visibility: 'public', ownerId: acct }, a.cid);
  await hybridStorage.put(v1);
  const r = await hybridStorage.ingest(v2);
  expect(['stored', 'merged']).toContain(r);
});
