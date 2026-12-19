/** @jest-environment node */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

let dir: string;
beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-ingest-'));
  process.env.DEMOS_DATA_DIR = dir;
  process.env.DEMOS_KEYSTORE = 'pin-only';
});
afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

import hybridStorage from './hybrid-storage';
import {
  createLocalAccount,
  exportBackup,
  getUnlocked,
  listDevices,
  lock,
  revokeDevice,
  unlock,
} from './device/keystore';
import {
  addDevice,
  createAccount,
  deviceKeyFromPrivate,
  generateDeviceKey,
  resolveSigchain,
} from '../../lib/core/identity';
import { CryptoUtilsViem } from '../../lib/hybrid/crypto';
import type { SignedObject } from '../../lib/hybrid/types';

const PIN = 'pin-1234';

async function mkAccount() {
  const dirA = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-ingest-a-'));
  const saved = process.env.DEMOS_DATA_DIR;
  process.env.DEMOS_DATA_DIR = dirA;
  try {
    await createLocalAccount({ displayName: 'A', deviceLabel: 'a', pin: PIN });
    return { accountId: getUnlocked()!.accountId, device: getUnlocked()!.device, dirA, saved };
  } finally {
    process.env.DEMOS_DATA_DIR = saved;
  }
}

describe('hybrid-storage device signing + ingest', () => {
  it('unlocked device signs; authorId = account DID gets chainSeq stamped', async () => {
    const { accountId } = await mkAccount();
    const obj = await hybridStorage.store({ type: 'probe', id: 's1', authorId: accountId } as any);
    expect(obj.data.chainSeq).toBe(0);
    expect(obj.publicKey).toBe(getUnlocked()!.device.address);
    expect(await hybridStorage.verifyData(obj)).toBe(true);
  });

  it('ingest accepts a did:demos record from an authorized device', async () => {
    const { accountId, device } = await mkAccount();
    // The account's sigchain is already held (put by createLocalAccount);
    // a record signed by its genesis device validates against it.
    const record = await CryptoUtilsViem.createSignedObject(
      { type: 'probe', id: 'r1', authorId: accountId, chainSeq: 0 },
      device.privateKey,
      device.address,
      {},
    );
    expect(await hybridStorage.ingest(record)).toBe('stored');
    // forged authorId (an account whose chain we don't hold) is rejected
    const forged = await CryptoUtilsViem.createSignedObject(
      { type: 'probe', id: 'r2', authorId: 'did:demos:' + '0'.repeat(64), chainSeq: 0 },
      device.privateKey,
      device.address,
      {},
    );
    expect(await hybridStorage.ingest(forged)).toBe('unauthorized');
  });

  it('ingest rejects a record signed by a revoked device at chainSeq >= fromSeq', async () => {
    const { accountId } = await mkAccount();
    // Build account: add second device, revoke it from seq 2.
    const state = await resolveSigchain(
      (await hybridStorage.query<any>('sigchain-link', { accountId })) as any,
    );
    const dev2 = generateDeviceKey();
    const add = await addDevice(state, getUnlocked()!.device, {
      address: dev2.address,
      label: 'phone',
      platform: 'android',
    });
    await hybridStorage.put(add);
    const state2 = await resolveSigchain(
      (await hybridStorage.query<any>('sigchain-link', { accountId })) as any,
    );
    const { revokeDevice: buildRevoke } = await import('../../lib/core/identity');
    const rev = await buildRevoke(state2, getUnlocked()!.device, dev2.address);
    await hybridStorage.put(rev);

    const record = await CryptoUtilsViem.createSignedObject(
      { type: 'probe', id: 'r3', authorId: accountId, chainSeq: 2 },
      dev2.privateKey,
      dev2.address,
      {},
    );
    expect(await hybridStorage.ingest(record)).toBe('unauthorized');
  });
});

describe('ingest ordering', () => {
  it('a batch [record, genesis] ends with the record stored after sigchain-first sort', async () => {
    const { accountId, device } = await mkAccount();
    const genesis = (await hybridStorage.query<any>('sigchain-link', { accountId }))[0];
    const record = await CryptoUtilsViem.createSignedObject(
      { type: 'probe', id: 'ord1', authorId: accountId, chainSeq: 0 },
      device.privateKey,
      device.address,
      {},
    );
    // simulate the route/pull ordering: sigchain-link first
    const batch = [record, genesis].sort((a: any, b: any) =>
      (a.data.type === 'sigchain-link' ? 0 : 1) - (b.data.type === 'sigchain-link' ? 0 : 1),
    );
    const results = [] as string[];
    for (const o of batch) results.push(await hybridStorage.ingest(o as any));
    expect(results).toEqual(['duplicate', 'stored']);
  });
});
