/** @jest-environment node */
import {
  addDevice,
  createAccount,
  deriveAccountId,
  deviceKeyFromPrivate,
  generateDeviceKey,
  isDeviceAuthorized,
  recoverAccount,
  resolveSigchain,
  revokeDevice,
  setRecovery,
  SigchainError,
  validateAuthorship,
} from './index';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/types';
import type { SigchainLinkData, SigchainState } from './types';

const NOW = new Date('2026-01-01T00:00:00.000Z');

async function freshAccount() {
  return createAccount({ label: 'laptop', platform: 'windows', now: NOW });
}

function entryFromKey(key: ReturnType<typeof generateDeviceKey>, label: string) {
  return { address: key.address, label, platform: 'android' as const };
}

describe('device keys', () => {
  it('generates a key with lowercase address and did:ethr DID', () => {
    const k = generateDeviceKey();
    expect(k.address).toMatch(/^0x[0-9a-f]{40}$/);
    expect(k.did).toBe(`did:ethr:${k.address}`);
    expect(k.privateKey).toMatch(/^0x[0-9a-fA-F]{64}$/);
  });

  it('deviceKeyFromPrivate validates and round-trips', () => {
    const k = generateDeviceKey();
    expect(deviceKeyFromPrivate(k.privateKey)).toEqual(k);
    expect(() => deviceKeyFromPrivate('0x1234')).toThrow();
    expect(() => deviceKeyFromPrivate('not-a-key')).toThrow();
  });
});

describe('createAccount / resolveSigchain', () => {
  it('produces a stable accountId: same genesis payload → same id', async () => {
    const a = await freshAccount();
    const g = a.genesis.data;
    if (g.op !== 'genesis') throw new Error('expected genesis');
    expect(a.accountId).toMatch(/^did:demos:[0-9a-f]{64}$/);
    expect(deriveAccountId({ device: g.device, at: g.at, nonce: g.nonce })).toBe(a.accountId);
    const state = await resolveSigchain([a.genesis]);
    expect(state.accountId).toBe(a.accountId);
    expect(state.headSeq).toBe(0);
    expect(Object.keys(state.devices)).toEqual([a.device.address]);
    expect(state.forks).toEqual([]);
    expect(state.errors).toEqual([]);
  });

  it('rejects a tampered genesis', async () => {
    const a = await freshAccount();
    const tampered: SignedObject<SigchainLinkData> = {
      ...a.genesis,
      data: { ...a.genesis.data, accountId: 'did:demos:' + '0'.repeat(64) },
    };
    await expect(resolveSigchain([tampered])).rejects.toThrow(SigchainError);
    await expect(resolveSigchain([])).rejects.toThrow('no-genesis');
  });
});

describe('add-device', () => {
  it('accepts a link signed by an active device', async () => {
    const a = await freshAccount();
    let state = await resolveSigchain([a.genesis]);
    const dev2 = generateDeviceKey();
    const link = await addDevice(state, a.device, entryFromKey(dev2, 'phone'));
    state = await resolveSigchain([a.genesis, link]);
    expect(state.devices[dev2.address].addedSeq).toBe(1);
    expect(state.headSeq).toBe(1);
  });

  it('rejects a link signed by a non-member', async () => {
    const a = await freshAccount();
    const state = await resolveSigchain([a.genesis]);
    const outsider = generateDeviceKey();
    const dev2 = generateDeviceKey();
    await expect(addDevice(state, outsider, entryFromKey(dev2, 'phone'))).rejects.toThrow(
      SigchainError,
    );
  });
});

describe('revoke-device', () => {
  it('revokes with fromSeq semantics enforced by validateAuthorship', async () => {
    const a = await freshAccount();
    let state = await resolveSigchain([a.genesis]);
    const dev2 = generateDeviceKey();
    const add = await addDevice(state, a.device, entryFromKey(dev2, 'phone'));
    state = await resolveSigchain([a.genesis, add]);
    const revoke = await revokeDevice(state, a.device, dev2.address, 2);
    state = await resolveSigchain([a.genesis, add, revoke]);
    expect(state.devices[dev2.address].revokedFromSeq).toBe(2);
    expect(state.devices[dev2.address].revokedAtSeq).toBe(2);

    const mkObj = (chainSeq: number, signer = dev2) =>
      ({
        cid: 'x',
        data: { authorId: state.accountId, chainSeq },
        timestamp: 0,
        signature: '0x',
        publicKey: signer.address,
        vectorClock: {},
      }) as SignedObject<{ authorId?: string; chainSeq?: number }>;
    // chainSeq 1 (< fromSeq 2, >= addedSeq 1) is still valid
    expect(validateAuthorship(mkObj(1), state)).toEqual({ ok: true });
    expect(validateAuthorship(mkObj(2), state)).toEqual({ ok: false, reason: 'device-revoked' });
    expect(validateAuthorship(mkObj(99), state)).toEqual({ ok: false, reason: 'device-revoked' });
    expect(isDeviceAuthorized(state, dev2.address, 1)).toBe(true);
    expect(isDeviceAuthorized(state, dev2.address, 2)).toBe(false);
  });

  it('a revoked device cannot sign later links', async () => {
    const a = await freshAccount();
    let state = await resolveSigchain([a.genesis]);
    const dev2 = generateDeviceKey();
    const add = await addDevice(state, a.device, entryFromKey(dev2, 'phone'));
    state = await resolveSigchain([a.genesis, add]);
    const revoke = await revokeDevice(state, a.device, dev2.address);
    state = await resolveSigchain([a.genesis, add, revoke]);
    // Builder refuses
    const dev3 = generateDeviceKey();
    await expect(addDevice(state, dev2, entryFromKey(dev3, 'tablet'))).rejects.toThrow(
      'unauthorized-signer',
    );
    // And a hand-forged (but validly signed) link is rejected by the resolver:
    // craft it against the pre-revocation state so the builder allows it.
    const preState = await resolveSigchain([a.genesis, add]);
    const forged = await addDevice(preState, dev2, entryFromKey(dev3, 'tablet'));
    forged.data.seq = state.headSeq + 1;
    forged.data.prev = state.headCid;
    forged.data.id = `${state.accountId}:${state.headSeq + 1}`;
    const resigned = await CryptoUtilsViem.createSignedObject(
      forged.data,
      dev2.privateKey,
      dev2.address,
      {},
      state.headCid,
    );
    const after = await resolveSigchain([a.genesis, add, revoke, resigned]);
    expect(after.headSeq).toBe(2);
    expect(after.errors.some((e) => e.includes('unauthorized-signer'))).toBe(true);
    expect(after.orphans).toContain(resigned.cid);
  });

  it('re-adding a revoked address is rejected (revocation is permanent)', async () => {
    const a = await freshAccount();
    let state = await resolveSigchain([a.genesis]);
    const dev2 = generateDeviceKey();
    const add = await addDevice(state, a.device, entryFromKey(dev2, 'phone'));
    state = await resolveSigchain([a.genesis, add]);
    const revoke = await revokeDevice(state, a.device, dev2.address);
    state = await resolveSigchain([a.genesis, add, revoke]);
    await expect(addDevice(state, a.device, entryFromKey(dev2, 'phone-again'))).rejects.toThrow(
      'device-already-exists',
    );
  });

  it('cannot revoke the last device without recovery; can with recovery', async () => {
    const a = await freshAccount();
    let state = await resolveSigchain([a.genesis]);
    await expect(revokeDevice(state, a.device, a.device.address)).rejects.toThrow('last-device');

    const recoveryKey = generateDeviceKey();
    const sr = await setRecovery(state, a.device, recoveryKey.address);
    state = await resolveSigchain([a.genesis, sr]);
    const revoke = await revokeDevice(state, a.device, a.device.address);
    state = await resolveSigchain([a.genesis, sr, revoke]);
    expect(state.devices[a.device.address].revokedAtSeq).toBe(2);
  });
});

describe('set-recovery / recover', () => {
  it('recovers the account with a new device signed by the recovery key', async () => {
    const a = await freshAccount();
    let state = await resolveSigchain([a.genesis]);
    const recoveryKey = generateDeviceKey();
    const sr = await setRecovery(state, a.device, recoveryKey.address);
    state = await resolveSigchain([a.genesis, sr]);
    expect(state.recoveryAddress).toBe(recoveryKey.address);

    const newDev = generateDeviceKey();
    const rec = await recoverAccount(state, recoveryKey, entryFromKey(newDev, 'new laptop'));
    state = await resolveSigchain([a.genesis, sr, rec]);
    expect(state.devices[newDev.address]).toBeDefined();
    expect(isDeviceAuthorized(state, newDev.address, 2)).toBe(true);
  });

  it('rejects recover signed by a device instead of the recovery key', async () => {
    const a = await freshAccount();
    let state = await resolveSigchain([a.genesis]);
    const recoveryKey = generateDeviceKey();
    const sr = await setRecovery(state, a.device, recoveryKey.address);
    state = await resolveSigchain([a.genesis, sr]);
    const newDev = generateDeviceKey();
    await expect(recoverAccount(state, a.device, entryFromKey(newDev, 'x'))).rejects.toThrow(
      'unauthorized-signer',
    );
  });
});

describe('forks', () => {
  it('picks the lowest cid at a forked seq, deterministically under shuffle', async () => {
    const a = await freshAccount();
    const state = await resolveSigchain([a.genesis]);
    const dev2 = generateDeviceKey();
    const dev3 = generateDeviceKey();
    const c1 = await addDevice(state, a.device, entryFromKey(dev2, 'phone'));
    const c2 = await addDevice(state, a.device, entryFromKey(dev3, 'tablet'));
    const winner = c1.cid < c2.cid ? c1 : c2;
    const loser = winner === c1 ? c2 : c1;

    for (const order of [
      [a.genesis, c1, c2],
      [a.genesis, c2, c1],
      [c2, a.genesis, c1],
    ]) {
      const s = await resolveSigchain(order);
      expect(s.headCid).toBe(winner.cid);
      expect(s.forks).toEqual([1]);
      expect(s.orphans).toContain(loser.cid);
    }
  });
});

describe('validateAuthorship', () => {
  it('rejects wrong-account and future/invalid chainSeq', async () => {
    const a = await freshAccount();
    const state = await resolveSigchain([a.genesis]);
    const mk = (authorId: string | undefined, chainSeq: unknown, pub = a.device.address) =>
      ({
        cid: 'x',
        data: { authorId, chainSeq },
        timestamp: 0,
        signature: '0x',
        publicKey: pub,
        vectorClock: {},
      }) as SignedObject<{ authorId?: string; chainSeq?: number }>;
    expect(validateAuthorship(mk('did:demos:other', 0), state)).toEqual({
      ok: false,
      reason: 'wrong-account',
    });
    expect(validateAuthorship(mk(state.accountId, 5), state)).toEqual({
      ok: false,
      reason: 'bad-chain-seq',
    });
    expect(validateAuthorship(mk(state.accountId, undefined), state)).toEqual({
      ok: false,
      reason: 'bad-chain-seq',
    });
    expect(validateAuthorship(mk(state.accountId, 0, generateDeviceKey().address), state)).toEqual({
      ok: false,
      reason: 'unknown-device',
    });
    expect(validateAuthorship(mk(state.accountId, 0), state)).toEqual({ ok: true });
  });
});

describe('device entry validation', () => {
  it('rejects bad label/platform/addedAt in builder and resolver', async () => {
    const a = await freshAccount();
    const state = await resolveSigchain([a.genesis]);
    const dev2 = generateDeviceKey();
    await expect(
      addDevice(state, a.device, { address: dev2.address, label: '', platform: 'android' }),
    ).rejects.toThrow('bad-device-label');
    await expect(
      addDevice(state, a.device, {
        address: dev2.address,
        label: 'x'.repeat(65),
        platform: 'android',
      }),
    ).rejects.toThrow('bad-device-label');
    await expect(
      addDevice(state, a.device, {
        address: dev2.address,
        label: 'ok',
        platform: 'ios' as 'android',
      }),
    ).rejects.toThrow('bad-device-platform');
    await expect(
      addDevice(state, a.device, {
        address: dev2.address,
        label: 'ok',
        platform: 'android',
        addedAt: 'not-a-date',
      }),
    ).rejects.toThrow('bad-device-added-at');
  });
});

describe('orphans', () => {
  it('ignores links from other accounts and unattached links', async () => {
    const a = await freshAccount();
    const b = await freshAccount();
    const stateB = await resolveSigchain([b.genesis]);
    const devB = generateDeviceKey();
    const alien = await addDevice(stateB, b.device, entryFromKey(devB, 'phone'));
    // alien is a valid link but belongs to account B → ignored/orphaned.
    // With two valid geneses the resolver picks the lowest cid deterministically.
    const state = await resolveSigchain([a.genesis, b.genesis, alien]);
    const winner = a.genesis.cid < b.genesis.cid ? a : b;
    const loser = winner === a ? b : a;
    expect(state.accountId).toBe(winner.accountId);
    expect(state.orphans).toContain(loser.genesis.cid);
    if (winner === a) {
      // alien belongs to B's chain and cannot attach to A's → orphan
      expect(state.headSeq).toBe(0);
      expect(state.orphans).toContain(alien.cid);
    } else {
      // B's genesis won, so B's own link legitimately extends it
      expect(state.headSeq).toBe(1);
      expect(state.headCid).toBe(alien.cid);
    }
  });
});
