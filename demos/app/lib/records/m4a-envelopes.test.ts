/** @jest-environment node */
// M4a review — sealed-envelope projections are authenticated and
// engine-validated: a member holding the content key cannot mint
// records in another member's name, tamper inner signatures, or
// version someone else's owned doc. Also covers private vote change
// receipts (receipt = envelope cid).
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '../../test-utils/accounts';
import { writeRecord } from './write';
import { serverView } from './server-view';
import {
  projectEnvelope, contentKeyFor, communityKeyHead, invalidateEnvelopeCache,
  validating, sealSigned,
} from './envelopes';
import { sealPayload, wrapContentKey, unwrapContentKey, generateContentKey, secretCacheSize } from '../../../lib/core/records/sealed';
import { pollBallots } from '../../../lib/core/records/views';
import { verifyReceipt } from '../vote-verification';
import { CryptoUtilsViem } from '../../../lib/hybrid/crypto';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex } from '@noble/hashes/utils';
import { loadSigchain, lock } from '../device/keystore';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

let author: TestAccount, voter: TestAccount, other: TestAccount;
const DAY = 86400000;
const past = (d = 1) => new Date(Date.now() - d * DAY).toISOString();
const future = (d = 1) => new Date(Date.now() + d * DAY).toISOString();

beforeAll(async () => {
  author = await mkTestAccount('env-author');
  voter = await mkTestAccount('env-voter');
  other = await mkTestAccount('env-other');
});

/** Inner signed object stamped the way store() stamps honest writes. */
async function innerSigned(
  acct: TestAccount, data: Record<string, any>, previousCid?: string,
): Promise<SignedObject<any>> {
  return CryptoUtilsViem.createSignedObject(
    {
      authorId: acct.accountId,
      chainSeq: (await loadSigchain(acct.accountId)).headSeq,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...data,
    },
    acct.device.privateKey, acct.device.address, {}, previousCid,
  ) as Promise<SignedObject<any>>;
}

/** Seal `inner` under the community's head epoch and write the envelope
 *  as `acct` (the same record shape sealSigned emits). */
async function sealAs(
  acct: TestAccount, communityId: string, inner: SignedObject<any>,
  extra: Record<string, any> = {},
): Promise<SignedObject<any>> {
  const head = await communityKeyHead(serverView, communityId);
  const epoch = head!.data.epoch;
  const key = await contentKeyFor(serverView, communityId, epoch, {
    accountId: acct.accountId, privateKey: acct.device.privateKey,
  });
  const sealed = sealPayload(key!, communityId, epoch, {
    d: inner.data, p: inner.previousCid ?? null,
    v: inner.vectorClock ?? {}, ts: inner.timestamp,
    s: inner.signature, pk: inner.publicKey, c: inner.cid,
  });
  const seq = (await serverView.heads(
    'private-envelope', (d) => d.communityId === communityId)).length;
  asAccount(acct);
  return writeRecord({
    type: 'private-envelope',
    id: `${communityId}|${acct.accountId}|${Math.random().toString(16).slice(2, 18).padEnd(16, '0')}`,
    communityId,
    seq, epoch, nonce: sealed.nonce, ciphertext: sealed.ciphertext,
    ...extra,
  });
}

async function mkPrivatePoll(communityId: string, id: string, eligible?: TestAccount[]) {
  asAccount(author);
  return writeRecord({
    type: 'poll', id, title: 'P', communityId, status: 'PUBLISHED',
    options: [{ id: 'o1', text: 'A' }, { id: 'o2', text: 'B' }],
    maxSelections: 1,
    eligibleVoterIds: (eligible ?? [author, voter]).map((a) => a.accountId),
    startDate: past(), endDate: future(),
  });
}

const signer = (a: TestAccount) => ({
  accountId: a.accountId, privateKey: a.device.privateKey,
});

it('(iv) an honest member ballot projects and is counted', async () => {
  const cid = 'env-comm-honest';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter, other] });
  await mkPrivatePoll(cid, 'poll-h', [author, voter, other]);
  asAccount(voter);
  await writeRecord({ type: 'ballot', id: `poll-h|${voter.accountId}`, pollId: 'poll-h', selections: ['o1'] });
  asAccount(author);
  const counted = await pollBallots(serverView, 'poll-h');
  expect(counted).toHaveLength(1);
  expect(counted[0].data.selections).toEqual(['o1']);
});

it('(i) a member sealing a ballot authored as another member is not projected', async () => {
  const cid = 'env-comm-forged';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter, other] });
  await mkPrivatePoll(cid, 'poll-f', [author, voter, other]);
  // voter seals an inner ballot claiming other.accountId authored it.
  const inner = await innerSigned(other, {
    type: 'ballot', id: `poll-f|${other.accountId}`, pollId: 'poll-f', selections: ['o2'],
  });
  // ...but signs it with voter's own device key (envelope honestly voter's).
  const forged = await CryptoUtilsViem.createSignedObject(
    inner.data, voter.device.privateKey, voter.device.address, {}, undefined,
  ) as SignedObject<any>;
  await sealAs(voter, cid, forged);
  asAccount(author);
  // No projection: neither by the id lookup nor in the tally.
  expect(await serverView.head('ballot', `poll-f|${other.accountId}`)).toBeUndefined();
  expect(await pollBallots(serverView, 'poll-f')).toHaveLength(0);
});

it('(ii) a tampered inner signature is not projected', async () => {
  const cid = 'env-comm-tamper';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter] });
  await mkPrivatePoll(cid, 'poll-t');
  const inner = await innerSigned(voter, {
    type: 'ballot', id: `poll-t|${voter.accountId}`, pollId: 'poll-t', selections: ['o1'],
  });
  inner.signature = `0x${'ab'.repeat(65)}`; // garbage signature
  await sealAs(voter, cid, inner);
  asAccount(author);
  expect(await serverView.head('ballot', `poll-t|${voter.accountId}`)).toBeUndefined();
  expect(await pollBallots(serverView, 'poll-t')).toHaveLength(0);
});

it('(iii) a non-author new version of an owned poll is not projected', async () => {
  const cid = 'env-comm-version';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter] });
  await mkPrivatePoll(cid, 'poll-v');
  asAccount(author);
  const pollHead = await serverView.head('poll', 'poll-v');
  expect(pollHead).toBeDefined();
  const inner = await innerSigned(voter, {
    type: 'poll', id: 'poll-v', title: 'hijacked', communityId: cid, status: 'PUBLISHED',
    options: [{ id: 'o1', text: 'A' }], maxSelections: 1,
    eligibleVoterIds: [voter.accountId],
    startDate: past(), endDate: future(),
    ownerId: voter.accountId,
  }, pollHead!.cid);
  await sealAs(voter, cid, inner);
  asAccount(author);
  const head = await serverView.head('poll', 'poll-v');
  expect(head?.data.title).toBe('P');
});

it('(v) a ballot sealed before its poll projects once the poll arrives', async () => {
  const cid = 'env-comm-late';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter] });
  // Ballot for a poll not yet held — inner validation retries.
  const inner = await innerSigned(voter, {
    type: 'ballot', id: `late-poll|${voter.accountId}`, pollId: 'late-poll', selections: ['o1'],
  });
  const env = await sealAs(voter, cid, inner);
  asAccount(author);
  expect(await projectEnvelope(env, signer(author))).toBeNull();
  // Poll lands — retry verdict must not have been cached.
  await mkPrivatePoll(cid, 'late-poll');
  asAccount(author);
  const proj = await projectEnvelope(env, signer(author));
  expect(proj?.data.type).toBe('ballot');
  expect(await pollBallots(serverView, 'late-poll')).toHaveLength(1);
});

it('(vi) two envelopes written concurrently by different authors both project', async () => {
  const cid = 'env-comm-concurrent';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter, other] });
  await mkPrivatePoll(cid, 'poll-cc', [author, voter, other]);
  // voter and other each seal a ballot from the same local view — under
  // ADR 038 author-bound ids they can't collide on `${communityId}|${seq}`.
  const innerV = await innerSigned(voter, {
    type: 'ballot', id: `poll-cc|${voter.accountId}`, pollId: 'poll-cc', selections: ['o1'],
  });
  const innerO = await innerSigned(other, {
    type: 'ballot', id: `poll-cc|${other.accountId}`, pollId: 'poll-cc', selections: ['o2'],
  });
  // sequential: asAccount switches the process-wide test signer
  const envV = await sealAs(voter, cid, innerV);
  const envO = await sealAs(other, cid, innerO);
  expect(envV.data.id).not.toBe(envO.data.id);
  expect(envV.data.id).toContain(`|${voter.accountId}|`);
  expect(envO.data.id).toContain(`|${other.accountId}|`);
  asAccount(author);
  expect(await projectEnvelope(envV, signer(author))).not.toBeNull();
  expect(await projectEnvelope(envO, signer(author))).not.toBeNull();
  const counted = await pollBallots(serverView, 'poll-cc');
  expect(counted).toHaveLength(2);
});

it('private vote change: one counted ballot, old receipt replaced, new counted', async () => {
  const cid = 'env-comm-change';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter] });
  await mkPrivatePoll(cid, 'poll-c');
  asAccount(voter);
  const b1 = await writeRecord({ type: 'ballot', id: `poll-c|${voter.accountId}`, pollId: 'poll-c', selections: ['o1'] });
  const receipt1 = b1.cid; // receipt = envelope cid
  // Walkthrough order: vote → withdraw → re-vote.
  await writeRecord(
    { type: 'ballot', id: `poll-c|${voter.accountId}`, pollId: 'poll-c', withdrawn: true },
    { previousCid: receipt1 },
  );
  const head = await serverView.head('ballot', `poll-c|${voter.accountId}`);
  const b2 = await writeRecord(
    { type: 'ballot', id: `poll-c|${voter.accountId}`, pollId: 'poll-c', selections: ['o2'] },
    { previousCid: head!.cid },
  );
  const receipt2 = b2.cid;
  asAccount(author);
  const counted = await pollBallots(serverView, 'poll-c');
  expect(counted).toHaveLength(1);
  expect(counted[0].cid).toBe(receipt2);
  const old = await verifyReceipt(receipt1, voter.accountId);
  expect(old.found).toBe(true);
  expect(old.status).toBe('replaced'); // head is a live re-vote, not the withdrawal
  const cur = await verifyReceipt(receipt2, voter.accountId);
  expect(cur.found).toBe(true);
  expect(cur.status).toBe('counted');
  expect(cur.verified).toBe(true);
  expect(cur.log?.seq).not.toBeNull();
  expect(typeof cur.log?.seq).toBe('number');
  invalidateEnvelopeCache(cid);
});

it('(vii) during inner validation the overlay serves cached projections only', async () => {
  // Re-entrancy contract behind the nested-overlay short-circuit: while
  // `validating` is non-empty, unprojected envelopes stay invisible and
  // already-projected ones remain readable — the store is not rescanned
  // per nested view query (previously that rescan compounded into
  // process-killing async churn on large private communities).
  const cid = 'env-comm-nested';
  await seedCommunity(author, cid, { visibility: 'private', members: [voter, other] });
  await mkPrivatePoll(cid, 'poll-n', [author, voter, other]);
  const env1 = await sealAs(voter, cid, await innerSigned(voter, {
    type: 'ballot', id: `poll-n|${voter.accountId}`, pollId: 'poll-n', selections: ['o1'],
  }));
  const env2 = await sealAs(other, cid, await innerSigned(other, {
    type: 'ballot', id: `poll-n|${other.accountId}`, pollId: 'poll-n', selections: ['o2'],
  }));
  asAccount(author);
  // Project env1 into the cache; env2 stays unprojected.
  expect(await projectEnvelope(env1, signer(author))).not.toBeNull();
  validating.add('test-inner-validation');
  try {
    const nested = (await serverView.heads('ballot', (d) => d.pollId === 'poll-n'));
    expect(nested.map((b) => b.cid)).toEqual([env1.cid]);
  } finally {
    validating.clear();
  }
  const settled = (await serverView.heads('ballot', (d) => d.pollId === 'poll-n'));
  expect(settled.map((b) => b.cid).sort()).toEqual([env1.cid, env2.cid].sort());
  invalidateEnvelopeCache(cid);
});

it('(viii) lock() drops the unwrap memo — no content keys survive in memory', async () => {
  const priv = author.device.privateKey;
  const pub = bytesToHex(secp256k1.getPublicKey(priv.replace(/^0x/, ''), false));
  const wrap = wrapContentKey(author.accountId, pub, generateContentKey());
  expect(unwrapContentKey(priv, author.accountId, wrap)).not.toBeNull();
  expect(secretCacheSize()).toBeGreaterThan(0);
  lock();
  expect(secretCacheSize()).toBe(0);
});

describe('T-019: duty-marked envelopes', () => {
  it('sealing marks protocol records as duty and leaves member writes unmarked', async () => {
    const cid = 'env-comm-duty-seal';
    await seedCommunity(author, cid, { visibility: 'private', members: [voter] });
    await mkPrivatePoll(cid, 'poll-ds');
    const store = (data: Record<string, any>) => { asAccount(author); return writeRecord(data); };
    const request = await innerSigned(voter, {
      type: 'token-request', id: `poll:poll-ds|req|${voter.accountId}`, voteKind: 'poll', voteId: 'poll-ds',
    });
    const ballot = await innerSigned(voter, {
      type: 'ballot', id: `poll-ds|${voter.accountId}`, pollId: 'poll-ds', selections: ['o1'],
    });
    expect((await sealSigned(request, signer(voter), store)).duty).toBe(true);
    expect((await sealSigned(ballot, signer(voter), store)).duty).toBeUndefined();
  });

  it('a member record hidden in a duty-marked envelope is not projected', async () => {
    const cid = 'env-comm-duty-mismatch';
    await seedCommunity(author, cid, { visibility: 'private', members: [voter] });
    await mkPrivatePoll(cid, 'poll-dm');
    const inner = await innerSigned(voter, {
      type: 'ballot', id: `poll-dm|${voter.accountId}`, pollId: 'poll-dm', selections: ['o1'],
    });
    const env = await sealAs(voter, cid, inner, { duty: true });
    expect(env.data.duty).toBe(true); // non-members accept and forward it...
    asAccount(author);
    // ...but members refuse to project it: the marker can't dodge the user limit.
    expect(await serverView.head('ballot', `poll-dm|${voter.accountId}`)).toBeUndefined();
    expect(await pollBallots(serverView, 'poll-dm')).toHaveLength(0);
  });
});
