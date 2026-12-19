/** @jest-environment node */
// M2d — adversarial suite. Every record below is forged the way a hostile
// peer could build it, then pushed through the real ingest path
// (hybridStorage.ingest — the same code POST /api/storage/sync uses).
import { mkTestAccount, asAccount, seedCommunity, seedProposal, sessionFor, type TestAccount } from '../../test-utils/accounts';
import { writeRecord } from './write';
import { serverView } from './server-view';
import hybridStorage from '../hybrid-storage';
import { CryptoUtilsViem } from '../../../lib/hybrid/crypto';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

let alice: TestAccount, mallory: TestAccount;
let rogueCommunity = '';
beforeAll(async () => {
  alice = await mkTestAccount('adv-alice');
  mallory = await mkTestAccount('adv-mallory');
  // One shared community for all tests — keeps the suite under the real
  // per-account rate limits (the engine counts every forged version too).
  rogueCommunity = 'adv-community';
  await seedCommunity(alice, rogueCommunity, { visibility: 'private' });
});

afterAll(async () => {
  await hybridStorage._waitForPendingDrainsForTests();
});

/** Forge a record signed by an arbitrary device key. */
const forge = async (acct: TestAccount, data: Record<string, unknown>, previousCid?: string) =>
  CryptoUtilsViem.createSignedObject(
    { authorId: acct.accountId, chainSeq: 0, createdAt: new Date().toISOString(), ...data },
    acct.device.privateKey, acct.device.address, {}, previousCid,
  ) as Promise<SignedObject<any>>;

/** The shared private community owned by alice. */
async function world() {
  return rogueCommunity;
}

describe('forged authorship', () => {
  it('rejects a membership entry mallory claims for alice', async () => {
    const cid = await world();
    // Mallory forges "alice joins" — author's sigchain won't match the
    // signing device, and the entry id isn't mallory's own.
    const forged = await forge(mallory, {
      type: 'membership', id: `${cid}|${alice.accountId}`,
      communityId: cid, accountId: alice.accountId, status: 'joined',
      authorId: alice.accountId,
    });
    await expect(hybridStorage.ingest(forged)).resolves.toMatch(/rejected|unauthorized/);
    expect(await serverView.head('membership', `${cid}|${alice.accountId}`)).toBeDefined(); // only alice's real one
  });

  it('rejects mallory claiming an invite authorizes her', async () => {
    const cid = await world();
    const forgedJoin = await forge(mallory, {
      type: 'membership', id: `${cid}|${mallory.accountId}`,
      communityId: cid, accountId: mallory.accountId, status: 'joined',
    });
    // Private community, no invite for mallory.
    await expect(hybridStorage.ingest(forgedJoin)).resolves.toMatch(/rejected|unauthorized/);
    expect(await serverView.head('membership', `${cid}|${mallory.accountId}`)).toBeUndefined();
  });

  it('rejects a forged invite from a non-member', async () => {
    const cid = await world();
    const forgedInvite = await forge(mallory, {
      type: 'invite', id: `${cid}|${mallory.accountId}`,
      communityId: cid, inviteeId: mallory.accountId, status: 'active',
    });
    // inviter-not-member is a view-dependent verdict (retryable): the
    // record parks in pending — it is never stored, and only validates
    // if the forger actually joins.
    const res = await hybridStorage.ingest(forgedInvite);
    expect(['pending', 'unauthorized', 'rejected']).toContain(res);
    expect(await serverView.head('invite', `${cid}|${mallory.accountId}`)).toBeUndefined();
  });
});

describe('forged documents', () => {
  it('rejects a community edit by a non-member', async () => {
    const cid = await world();
    const head = await serverView.head('community', cid);
    const forged = await forge(mallory, {
      ...head!.data, name: 'Renamed by Mallory', updatedAt: new Date().toISOString(),
    }, head!.cid);
    await expect(hybridStorage.ingest(forged)).resolves.toMatch(/rejected|unauthorized/);
    expect((await serverView.head('community', cid))!.data.name).not.toBe('Renamed by Mallory');
  });

  it('rejects a version with a fabricated previousCid', async () => {
    const cid = await world();
    const forged = await forge(alice, {
      type: 'community', id: cid, name: 'Phantom update', visibility: 'private',
      ownerId: alice.accountId, updatedAt: new Date().toISOString(),
    }, 'bafkreiforgedpreviouscid0000000000000000000000000000000');
    // A version naming a parent the node never saw parks as pending — it
    // can never be validated, and it must never be stored as a head.
    const res = await hybridStorage.ingest(forged);
    expect(['pending', 'unauthorized', 'rejected']).toContain(res);
    expect((await serverView.head('community', cid))!.data.name).not.toBe('Phantom update');
  });

  it('rejects a creation that reuses an existing id', async () => {
    const cid = await world();
    const forged = await forge(mallory, {
      type: 'community', id: cid, name: 'Id squat', visibility: 'private',
      ownerId: mallory.accountId,
    });
    await expect(hybridStorage.ingest(forged)).resolves.toMatch(/rejected|unauthorized/);
  });
});

describe('forged ballots', () => {
  it('rejects an ineligible ballot and a ballot signed as someone else', async () => {
    const cid = await world();
    const pid = 'adv-poll-1';
    asAccount(alice);
    await writeRecord({
      type: 'poll', id: pid, options: [{ id: 'o1' }, { id: 'o2' }], maxSelections: 1,
      status: 'PUBLISHED', communityId: cid, eligibleVoterIds: [alice.accountId],
      startDate: new Date(Date.now() - 86400e3).toISOString(),
      endDate: new Date(Date.now() + 86400e3).toISOString(),
    });
    // Mallory wasn't invited → not eligible.
    const fakeBallot = await forge(mallory, {
      type: 'ballot', id: `${pid}|${mallory.accountId}`, pollId: pid,
      selections: ['o1'],
    });
    // This private poll may not project into the ingest view until its
    // envelope/key dependency is available. Pending is a fail-closed
    // outcome too: the forged ballot must never enter the live heads.
    await expect(hybridStorage.ingest(fakeBallot)).resolves.toMatch(/rejected|unauthorized|pending/);
    expect(await serverView.head('ballot', `${pid}|${mallory.accountId}`)).toBeUndefined();
    // Mallory forges a ballot claiming alice's id.
    const spoofed = await forge(mallory, {
      type: 'ballot', id: `${pid}|${alice.accountId}`, pollId: pid,
      selections: ['o2'], authorId: alice.accountId,
    });
    await expect(hybridStorage.ingest(spoofed)).resolves.toMatch(/rejected|unauthorized/);
  });
});

describe('tampering and replay', () => {
  it('rejects a record whose data was altered after signing', async () => {
    const cid = await world();
    const forged = await forge(mallory, {
      type: 'invite', id: `${cid}|${mallory.accountId}`, communityId: cid,
      inviteeId: mallory.accountId, status: 'active',
    });
    forged.data = { ...forged.data, status: 'revoked' }; // tamper post-signature
    await expect(hybridStorage.ingest(forged)).resolves.toMatch(/rejected|unauthorized/);
  });

  it('stores a valid record once, then treats replay as duplicate', async () => {
    const cid = await world();
    const inv = await forge(alice, {
      type: 'invite', id: `${cid}|${mallory.accountId}`, communityId: cid,
      inviteeId: mallory.accountId, status: 'active',
    });
    await expect(hybridStorage.ingest(inv)).resolves.toBe('stored');
    await expect(hybridStorage.ingest(inv)).resolves.toBe('duplicate');
  });

  it('rejects a bogus merge whose content is not the real merge', async () => {
    const cid = await world();
    await seedProposal(alice, 'adv-prop-1', { communityId: cid });
    const head = await serverView.head('proposal', 'adv-prop-1');
    const forged = await forge(alice, {
      ...head!.data, title: 'Sneaky merge edit',
      mergeOf: [head!.cid, head!.cid], // claims a merge that never happened
      updatedAt: new Date().toISOString(),
    });
    await expect(hybridStorage.ingest(forged)).resolves.toMatch(/rejected|unauthorized/);
    expect((await serverView.head('proposal', 'adv-prop-1'))!.data.title).not.toBe('Sneaky merge edit');
  });
});

describe('device authorization', () => {
  it('rejects a record signed by a device outside the claimed account', async () => {
    const cid = rogueCommunity;
    // Mallory generates a brand-new key NOT linked into her sigchain and
    // signs a record claiming her account — the sigchain won't authorize it.
    const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
    const roguePk = generatePrivateKey();
    const rogueAddr = privateKeyToAccount(roguePk).address;
    const rogueAcct = { accountId: mallory.accountId, device: { privateKey: roguePk, address: rogueAddr } } as unknown as TestAccount;
    const forged = await forge(rogueAcct, {
      type: 'invite', id: `${cid}|${alice.accountId}`, communityId: cid,
      inviteeId: alice.accountId, status: 'active',
    });
    await expect(hybridStorage.ingest(forged)).resolves.toMatch(/rejected|unauthorized/);
  });
});

describe('sealed-envelope forgery (M4a)', () => {
  it('stores a member\'s envelope but never projects a ballot it authored as someone else', async () => {
    // Mallory is a real member here — she holds the content key, so the
    // only thing standing between her and a forged projection is the
    // authenticated inner check.
    await seedCommunity(alice, 'adv-env-comm', { visibility: 'private', members: [mallory] });
    asAccount(alice);
    const pid = 'adv-env-poll';
    await writeRecord({
      type: 'poll', id: pid, title: 'P', communityId: 'adv-env-comm', status: 'PUBLISHED',
      options: [{ id: 'o1' }, { id: 'o2' }], maxSelections: 1,
      eligibleVoterIds: [alice.accountId, mallory.accountId],
      startDate: new Date(Date.now() - 86400e3).toISOString(),
      endDate: new Date(Date.now() + 86400e3).toISOString(),
    });
    // Mallory seals a ballot claiming alice authored it, signed by her own key.
    const inner = await forge(mallory, {
      type: 'ballot', id: `${pid}|${alice.accountId}`, pollId: pid,
      selections: ['o2'], authorId: alice.accountId,
    });
    const { sealPayload } = await import('../../../lib/core/records/sealed');
    const { contentKeyFor, communityKeyHead } = await import('./envelopes');
    const head = await communityKeyHead(serverView, 'adv-env-comm');
    const key = await contentKeyFor(serverView, 'adv-env-comm', head!.data.epoch, {
      accountId: mallory.accountId, privateKey: mallory.device.privateKey,
    });
    const sealed = sealPayload(key!, 'adv-env-comm', head!.data.epoch, {
      d: inner.data, p: inner.previousCid ?? null, v: inner.vectorClock ?? {},
      ts: inner.timestamp, s: inner.signature, pk: inner.publicKey, c: inner.cid,
    });
    const seq = (await serverView.heads(
      'private-envelope', (d) => d.communityId === 'adv-env-comm')).length;
    const env = await forge(mallory, {
      type: 'private-envelope', id: `adv-env-comm|${seq}`, communityId: 'adv-env-comm',
      seq, epoch: head!.data.epoch, nonce: sealed.nonce, ciphertext: sealed.ciphertext,
    });
    // The envelope itself is a valid signed record — ingest stores it…
    await expect(hybridStorage.ingest(env)).resolves.toBe('stored');
    // …but its forged inner must never project or count.
    asAccount(alice);
    expect(await serverView.head('ballot', `${pid}|${alice.accountId}`)).toBeUndefined();
    const { pollBallots } = await import('../../../lib/core/records/views');
    expect(await pollBallots(serverView, pid)).toHaveLength(0);
  });
});
