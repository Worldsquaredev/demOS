/**
 * Test accounts for the entry model (M2b-1). Suites that exercise
 * engine-enforced types need REAL did:demos accounts — the engine
 * checks authorship against the sigchain. This helper creates accounts
 * via core identity, parks their links in the shared in-memory store,
 * and swaps the process-wide test signer so writeRecord signs as a
 * chosen account's device.
 */
import { createAccount, type DeviceKey, type SigchainLinkData } from '../../lib/core/identity';
import type { SignedObject } from '../../lib/hybrid/storage/types';
import hybridStorage from '../lib/hybrid-storage';
import { writeRecord } from '../lib/records/write';

export interface TestAccount {
  accountId: string;
  device: DeviceKey;
  links: SignedObject<SigchainLinkData>[];
}

const made = new Map<string, TestAccount>();

/** Create (or fetch) a real account and store its sigchain links. */
export async function mkTestAccount(name = 'a'): Promise<TestAccount> {
  const existing = made.get(name);
  if (existing) return existing;
  const { accountId, device, genesis } = await createAccount({ label: name, platform: 'other' });
  const acct: TestAccount = { accountId, device, links: [genesis] };
  for (const l of acct.links) await hybridStorage.put(l).catch(() => {});
  made.set(name, acct);
  return acct;
}

/**
 * Point the process-wide test signer at `acct`'s device — subsequent
 * store()/writeRecord calls sign as this account.
 */
export function asAccount(acct: TestAccount): void {
  const g = (globalThis as any).__demosStorage;
  g.testSigner = {
    privateKey: acct.device.privateKey,
    publicKey: acct.device.address,
    did: `did:ethr:${acct.device.address.toLowerCase()}`,
    accountId: acct.accountId,
  };
}

/** Seed a community doc + the owner's (and given members') memberships. */
export async function seedCommunity(
  owner: TestAccount, id: string,
  opts: { visibility?: 'public' | 'private'; members?: TestAccount[] } = {},
) {
  asAccount(owner);
  await writeRecord({ type: 'community', id, name: id, visibility: opts.visibility ?? 'public' });
  await writeRecord({ type: 'membership', id: `${id}|${owner.accountId}`, communityId: id, accountId: owner.accountId, status: 'joined' });
  for (const m of opts.members ?? []) {
    if (opts.visibility === 'private') {
      // The owner issues an active invite before the member can join.
      const inv = await import('../lib/records/server-view').then((x) => x.serverView.head('invite', `${id}|${m.accountId}`));
      await writeRecord({
        type: 'invite', id: `${id}|${m.accountId}`, communityId: id,
        inviteeId: m.accountId, status: 'active',
      }, { previousCid: inv?.cid });
    }
    asAccount(m);
    await writeRecord({ type: 'membership', id: `${id}|${m.accountId}`, communityId: id, accountId: m.accountId, status: 'joined' });
  }
  asAccount(owner);
  if (opts.visibility === 'private' && (opts.members?.length ?? 0) > 0) {
    // M3c: members' community content is sealed — they can only act once
    // the owner has re-wrapped the content key for them. On a live node
    // this happens when the owner's ingest sees the membership; in-suite
    // the owner re-keys explicitly (same code path).
    const { issueCommunityKey } = await import('../lib/records/envelopes');
    const { serverView } = await import('../lib/records/server-view');
    const hybridStorage = (await import('../lib/hybrid-storage')).default;
    await issueCommunityKey(
      serverView, id,
      { accountId: owner.accountId, privateKey: owner.device.privateKey, did: owner.device.did },
      (d) => hybridStorage.store(d),
    );
  }
}

/** Seed a proposal doc + optional collaboration entries. */
export async function seedProposal(
  owner: TestAccount, id: string,
  opts: {
    communityId?: string; status?: string; title?: string;
    collaborators?: { account: TestAccount; role: 'admin' | 'editor' | 'viewer'; status?: string }[];
  } = {},
) {
  asAccount(owner);
  await writeRecord({
    type: 'proposal', id, title: opts.title ?? id,
    status: opts.status ?? 'draft', communityId: opts.communityId,
  });
  for (const c of opts.collaborators ?? []) {
    const prev = await import('../lib/records/server-view').then((m) => m.serverView.head('collaboration', `${id}|${c.account.accountId}`));
    asAccount(owner);
    await writeRecord({
      type: 'collaboration', id: `${id}|${c.account.accountId}`, proposalId: id,
      collaboratorId: c.account.accountId, role: c.role, status: 'invited',
    }, { previousCid: prev?.cid });
    if (c.status === 'accepted') {
      asAccount(c.account);
      const head = await import('../lib/records/server-view').then((m) => m.serverView.head('collaboration', `${id}|${c.account.accountId}`));
      await writeRecord({
        type: 'collaboration', id: `${id}|${c.account.accountId}`, proposalId: id,
        collaboratorId: c.account.accountId, role: c.role, status: 'accepted',
      }, { previousCid: head?.cid });
    }
  }
  asAccount(owner);
}

/** Seed an active second entry. */
export async function seedSecond(by: TestAccount, proposalId: string) {
  asAccount(by);
  await writeRecord({ type: 'second', id: `${proposalId}|${by.accountId}`, proposalId, active: true });
}

/** Mock a session for `acct` — use with jest.mocked(getServerSession). */
export function sessionFor(acct: TestAccount | null) {
  return acct ? ({ user: { id: acct.accountId, name: null, email: null, image: null } } as any) : (null as any);
}
