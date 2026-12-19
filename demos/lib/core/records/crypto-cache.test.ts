/** @jest-environment node */
/**
 * Memoized pure crypto: cache hits return the same verdict, changed
 * inputs miss, and a tampered signature under a cached cid is still
 * rejected (keys carry the signature bytes too).
 */
import { bls12_381 } from '@noble/curves/bls12-381';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { secp256k1 } from '@noble/curves/secp256k1';
import { cryptoCache } from './crypto-cache';
import {
  panelKeygen, verifyPop, tokenMessage, blind, signBlinded, unblind,
  verifyToken, verifyAggregateToken, verifyBlindIssue,
} from '../voting/blind';
import { recoverSignerPubKey, wrapContentKey, unwrapContentKey } from './sealed';
import { createAccount } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';

describe('cryptoCache LRU', () => {
  it('caches true and false, refreshes on hit, evicts oldest', () => {
    const c = cryptoCache<boolean>(3);
    c.set('a', true); c.set('b', false);
    expect(c.get('b')).toBe(false);
    expect(c.get('x')).toBeUndefined();
    c.set('c', true); c.set('d', true);
    expect(c.get('a')).toBeUndefined(); // evicted — 'b'/'c' newer than 'a'
    expect(c.get('d')).toBe(true);
    c.clear();
    expect(c.size).toBe(0);
  });
});

describe('memoized BLS verifies', () => {
  const members = [panelKeygen(), panelKeygen(), panelKeygen()];
  const msg = tokenMessage('vote-1', 'ballotKey-abc');

  it('verifyPop: same verdict on repeat; tampered pop still rejected', () => {
    const { pk, pop } = members[0];
    expect(verifyPop(pk, pop)).toBe(true);
    expect(verifyPop(pk, pop)).toBe(true); // hit
    expect(verifyPop(pk, `00${pop.slice(2)}`)).toBe(false);
    expect(verifyPop(members[1].pk, pop)).toBe(false);
  });

  it('verifyToken / verifyAggregateToken: valid caches, tampered sig rejected', () => {
    const { blinded, r } = blind(msg);
    const sigs = members.map((m) => unblind(signBlinded(
      m.sk, blinded), r));
    const pks = members.map((m) => m.pk);
    expect(verifyToken(msg, sigs, pks)).toBe(true);
    expect(verifyToken(msg, sigs, pks)).toBe(true);
    const aggSig = bytesToHex(bls12_381.aggregateShortSignatures(sigs));
    expect(verifyAggregateToken(msg, aggSig, pks)).toBe(true);
    expect(verifyAggregateToken(msg, aggSig, pks)).toBe(true);
    // Same aggregate slot, wrong signature bytes → must still fail.
    const bad = bytesToHex(bls12_381.aggregateShortSignatures(sigs.slice(0, 2)));
    expect(verifyAggregateToken(msg, bad, pks)).toBe(false);
    expect(verifyAggregateToken(msg, bad, pks)).toBe(false);
  });

  it('verifyBlindIssue: valid caches, wrong pk rejected', () => {
    const { blinded } = blind(msg);
    const iss = signBlinded(members[0].sk, blinded);
    expect(verifyBlindIssue(blinded, iss, members[0].pk)).toBe(true);
    expect(verifyBlindIssue(blinded, iss, members[0].pk)).toBe(true);
    expect(verifyBlindIssue(blinded, iss, members[1].pk)).toBe(false);
  });
});

describe('memoized secp256k1 paths', () => {
  it('recoverSignerPubKey: same cid+signature hits; tampered signature misses', async () => {
    const acct = await createAccount({ label: 'memo', platform: 'other' });
    const other = await createAccount({ label: 'memo-b', platform: 'other' });
    const withCid = {
      data: { type: 'profile', id: 'p1' },
      publicKey: acct.device.address,
      timestamp: 1_800_000_000_000,
      vectorClock: {}, cid: 'bafk-memo-cid-1',
    };
    const signature = await CryptoUtilsViem.signData(withCid as any, acct.device.privateKey);
    const obj = { ...withCid, signature } as SignedObject<any>;
    const pub = await recoverSignerPubKey(obj);
    expect(pub).toBeTruthy();
    expect(await recoverSignerPubKey(obj)).toBe(pub); // hit
    // A forged object reusing the same cid but signed by a different key
    // must not be served the cached recovery.
    const forged = {
      ...withCid,
      signature: await CryptoUtilsViem.signData(withCid as any, other.device.privateKey),
    } as SignedObject<any>;
    const pub2 = await recoverSignerPubKey(forged);
    expect(pub2).toBeTruthy();
    expect(pub2).not.toBe(pub);
  });

  it('verifySignedObject: valid caches; a forged same-cid signature still fails', async () => {
    const acct = await createAccount({ label: 'memo4', platform: 'other' });
    const other = await createAccount({ label: 'memo5', platform: 'other' });
    const preimage = {
      data: { type: 'profile', id: 'p9' },
      publicKey: acct.device.address,
      timestamp: 1_800_000_000_000,
      vectorClock: {},
    };
    const withCid = { ...preimage, cid: await CryptoUtilsViem.generateCID(preimage) };
    const obj = {
      ...withCid,
      signature: await CryptoUtilsViem.signData(withCid as any, acct.device.privateKey),
    } as SignedObject<any>;
    expect(await CryptoUtilsViem.verifySignedObject(obj)).toBe(true);
    expect(await CryptoUtilsViem.verifySignedObject(obj)).toBe(true); // hit
    const forged = {
      ...withCid,
      signature: await CryptoUtilsViem.signData(withCid as any, other.device.privateKey),
    } as SignedObject<any>;
    expect(await CryptoUtilsViem.verifySignedObject(forged)).toBe(false);
    expect(await CryptoUtilsViem.verifySignedObject(forged)).toBe(false);
  });

  it('unwrapContentKey: valid roundtrip caches; tampered wrap misses', async () => {
    const acct = await createAccount({ label: 'memo2', platform: 'other' });
    const other = await createAccount({ label: 'memo3', platform: 'other' });
    const key = bytesToHex(randomBytes(32));
    const pubHex = bytesToHex(secp256k1.getPublicKey(acct.device.privateKey.slice(2), false));
    const wrap = wrapContentKey(acct.accountId, pubHex, key);
    expect(unwrapContentKey(acct.device.privateKey, acct.accountId, wrap)).toBe(key);
    expect(unwrapContentKey(acct.device.privateKey, acct.accountId, wrap)).toBe(key);
    const bad = { ...wrap, wrappedKey: `00${wrap.wrappedKey.slice(2)}` };
    expect(unwrapContentKey(acct.device.privateKey, acct.accountId, bad)).toBeNull();
    expect(unwrapContentKey(other.device.privateKey, acct.accountId, wrap)).toBeNull();
  });
});
