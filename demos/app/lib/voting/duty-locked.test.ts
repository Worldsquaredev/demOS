// @jest-environment node
/**
 * ADR 076 — locked-device duty: the duty key signs panel/tally records,
 * the split secrets doc keeps duty state readable while `choice` stays
 * behind the device key, and a locked voter tick submits a ballot from
 * the precomputed `sealed` fields without ever seeing the choice.
 */
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '../../test-utils/accounts';
import { writeRecord } from '../records/write';
import { serverView } from '../records/server-view';
import { votePanel } from '../../../lib/core/voting/anon';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { utf8ToBytes, randomBytes } from '@noble/hashes/utils';
import fs from 'node:fs/promises';
import {
  getDutyKey, _setDutyKeyForTests, _resetDutyKeyPublishedForTests,
  ensureDutyKeyPublished, type DutyKey,
} from '../device/duty-key';
import { runVotingDuty, ensureSealedBallot } from './duty';
import hybridStorage from '../hybrid-storage';
import {
  getVoteSecrets, updateVoteSecrets, secretsUnlocked,
  getDutySecrets, updateDutySecrets, secretsFilePath,
} from './secrets';
import path from 'node:path';

const accts: TestAccount[] = [];
const g = () => (globalThis as any).__demosStorage;
const lock = () => { g().testSigner = {}; };

beforeAll(async () => {
  process.env.DEMOS_ANON_DELAY_MS = '0';
  process.env.DEMOS_TOKEN_TIMEOUT_MS = '0';
  for (const l of 'abc') accts.push(await mkTestAccount(`dk-${l}`));
  await seedCommunity(accts[0], 'dk-com', { members: accts.slice(1) });
}, 120000);

/** Publish this device's duty-key record while unlocked, then lock and
 *  install the derived duty key — returns the key the locked session
 *  will use. */
async function bindAndLock(a: TestAccount): Promise<DutyKey> {
  asAccount(a);
  _resetDutyKeyPublishedForTests();
  await ensureDutyKeyPublished();
  const dk = await getDutyKey();
  expect(dk).not.toBeNull();
  _setDutyKeyForTests(dk);
  lock();
  expect(secretsUnlocked()).toBe(false);
  return dk!;
}

async function seedAnonPoll(pollId: string) {
  _setDutyKeyForTests(null); // each test's accounts derive their own
  asAccount(accts[0]);
  await writeRecord({
    type: 'poll', id: pollId, title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId: 'dk-com', anonymous: true,
    eligibleVoterIds: accts.map((a) => a.accountId),
    startDate: new Date(Date.now() - 86400_000).toISOString(),
    endDate: new Date(Date.now() + 86400_000).toISOString(),
  });
  const panel = await votePanel(serverView, 'poll', pollId);
  if (!panel) throw new Error('no panel');
  return panel;
}

describe('duty key on a locked device', () => {
  it('publishes a binding record while unlocked, then signs panel-key records with it while locked', async () => {
    const pollId = 'dk-poll-1';
    await seedAnonPoll(pollId);
    const dk = await bindAndLock(accts[0]);
    const head = await serverView.head('duty-key', `duty-key|${dk.deviceAddress}`);
    expect(head?.data.dutyAddress).toBe(dk.address);
    expect(head?.publicKey).toBe(dk.deviceAddress);

    const panel = await votePanel(serverView, 'poll', pollId);
    expect(panel!.pool).toContain(accts[0].accountId);
    await runVotingDuty();
    const pk = await serverView.head('panel-key', `poll:${pollId}|${accts[0].accountId}`);
    expect(pk).not.toBeNull();
    // The record is authored BY the duty address (not the device).
    expect(pk!.publicKey).toBe(dk.address);
    expect(pk!.data.authorId).toBe(accts[0].accountId);
  });

  it('split secrets: locked reads see the duty doc only, and locked writes can never hold the choice', async () => {
    const pollId = 'dk-poll-2';
    await seedAnonPoll(pollId);
    asAccount(accts[1]);
    _setDutyKeyForTests(null);
    _resetDutyKeyPublishedForTests();
    await ensureDutyKeyPublished();
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter = {
        ballotPrivKey: '0x11', ballotKey: 'bk', requests: [], issued: [],
        pending: true, choice: { selections: ['o1'] }, ballotCids: [],
        keyByCid: {}, choiceRev: 1,
      };
      cur.panel = { blsSk: 'aa', blsPk: 'bb', pop: 'cc' };
      return cur;
    });
    const dk = await getDutyKey();
    _setDutyKeyForTests(dk);
    lock();
    // Locked: no merged view, but the duty doc reads fine — without choice.
    expect(await getVoteSecrets('poll', pollId)).toBeNull();
    const duty = await getDutySecrets('poll', pollId);
    expect(duty?.panel?.blsSk).toBe('aa');
    expect(duty?.voter?.ballotKey).toBe('bk');
    expect(duty?.voter?.choice).toBeUndefined();
    // A locked write cannot smuggle v1 fields into the duty doc.
    await updateDutySecrets('poll', pollId, (cur) => {
      cur.voter!.pending = false;
      (cur.voter as any).choice = { selections: ['o2'] };
      return cur;
    });
    const after = await getDutySecrets('poll', pollId);
    expect(after?.voter?.pending).toBe(false);
    expect(after?.voter?.choice).toBeUndefined();
    // …and the account doc is untouched while locked (still holds it).
    await updateVoteSecrets('poll', pollId, (c) => c).catch((e) =>
      expect(e.message).toBe('device-locked'));
    asAccount(accts[1]);
    const merged = await getVoteSecrets('poll', pollId);
    expect(merged?.voter?.choice).toEqual({ selections: ['o1'] });
    expect(merged?.voter?.pending).toBe(false); // v2 flag merged back
  });

  it('migrates a legacy all-in-one v1 doc into the v1/v2 split, idempotently', async () => {
    asAccount(accts[2]);
    _setDutyKeyForTests(null);
    const priv = accts[2].device.privateKey;
    const hexKey = (k: string) => new Uint8Array(
      (k.startsWith('0x') ? k.slice(2) : k).match(/../g)!.map((x) => parseInt(x, 16)));
    const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    // Write a legacy doc straight to the v1 file — choice AND panel in one.
    const k1 = hkdf(sha256, hexKey(priv), undefined, utf8ToBytes('demos-vote-secrets-v1'), 32);
    const legacy = {
      'poll:dk-poll-3': {
        voter: {
          ballotPrivKey: '0x22', ballotKey: 'bk3', requests: [], issued: [],
          pending: true, choice: { selections: ['o2'] }, ballotCids: [],
          keyByCid: { c1: 'k1' }, choiceRev: 4,
        },
        panel: { blsSk: 'sk3', blsPk: 'pk3', pop: 'pp3' },
      },
    };
    const nonce = randomBytes(24);
    const ct = xchacha20poly1305(k1, nonce, new Uint8Array(0))
      .encrypt(utf8ToBytes(JSON.stringify(legacy)));
    await fs.mkdir(path.dirname(secretsFilePath()), { recursive: true });
    await fs.writeFile(secretsFilePath(), JSON.stringify({ nonce: hexOf(nonce), ct: hexOf(ct) }), { mode: 0o600 });
    // First merged access migrates; second is a no-op (idempotent).
    const m1 = await getVoteSecrets('poll', 'dk-poll-3');
    const m2 = await getVoteSecrets('poll', 'dk-poll-3');
    expect(m1?.voter?.choice).toEqual({ selections: ['o2'] });
    expect(m1?.panel?.blsSk).toBe('sk3');
    expect(m2?.voter?.ballotKey).toBe('bk3');
    const duty = await getDutySecrets('poll', 'dk-poll-3');
    expect(duty?.panel?.blsSk).toBe('sk3');
    expect(duty?.voter?.choice).toBeUndefined();
  });

  it('a locked voter tick signs the ballot from the precomputed seal — never touching the choice', async () => {
    const pollId = 'dk-poll-4';
    await seedAnonPoll(pollId);
    // Everyone's duty once while unlocked: panel keys + binding records.
    for (const a of accts) {
      asAccount(a);
      _resetDutyKeyPublishedForTests();
      await ensureDutyKeyPublished();
      await runVotingDuty();
    }
    // The voter opens a vote — unlocked: requests publish and the
    // sealed ballot is precomputed for choiceRev 1.
    const voter = accts[2];
    asAccount(voter);
    _setDutyKeyForTests(null);
    const { generateDeviceKey } = await import('../../../lib/core/identity/keys');
    const bk = generateDeviceKey();
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter = {
        ballotPrivKey: bk.privateKey, ballotKey: bk.address,
        requests: [], issued: [], pending: true,
        choice: { selections: ['o1'] }, ballotCids: [], keyByCid: {}, choiceRev: 1,
      };
      return cur;
    });
    await runVotingDuty(); // publishes token-requests
    // Panel members issue; the voter adopts and completes its token.
    for (let i = 0; i < 4; i++) {
      for (const a of accts) { asAccount(a); await runVotingDuty(); }
    }
    const withToken = await getVoteSecrets('poll', pollId);
    expect(withToken?.voter?.token).toBeTruthy();
    // The rev-1 ballot was already submitted while unlocked. Re-vote to
    // rev 2 — seal it while unlocked, then lock: the locked tick must
    // submit the new ballot from `sealed` alone.
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter!.pending = true;
      cur.voter!.choice = { selections: ['o2'] };
      cur.voter!.choiceRev = 2;
      cur.voter!.submitAfter = 0;
      return cur;
    });
    await ensureSealedBallot('poll', pollId);
    const pre = await getVoteSecrets('poll', pollId);
    expect(pre?.voter?.sealed?.forChoiceRev).toBe(2);
    const dk = await getDutyKey();
    _setDutyKeyForTests(dk);
    lock();
    await runVotingDuty();
    const duty = await getDutySecrets('poll', pollId);
    const v = duty!.voter!;
    expect(v.pending).toBe(false);
    // The rev-1 ballot never left the outbox — it is dropped and the
    // rev-2 ballot signs as a fresh root (nothing could chain to it).
    expect(v.ballotCids.length).toBe(1);
    const rec = v.outbox![v.outbox!.length - 1].record as any;
    expect(rec.data.type).toBe('anon-ballot');
    expect(rec.data.ciphertext).toBe((pre!.voter!.sealed!.fields as any).ciphertext);
    expect(v.sealedSends).toEqual([{ cid: v.ballotCids[0], rev: 2 }]);
    // The choice and the reveal key never entered the duty doc.
    expect(v.choice).toBeUndefined();
    expect(v.keyByCid).toBeUndefined();
  });

  it('signs peer auth and relay identity with the duty key while locked', async () => {
    const dk = await bindAndLock(accts[0]);
    const headers = await hybridStorage.peerAuthHeaders('http://peer.example/api/storage/sync');
    expect(headers['x-demos-node-did']).toBe(dk.did);
    expect(headers['x-demos-node-signature']).toBeTruthy();
    expect(hybridStorage.nodeRelayIdentity()?.did).toBe(dk.did);
    asAccount(accts[0]);
  });
});
