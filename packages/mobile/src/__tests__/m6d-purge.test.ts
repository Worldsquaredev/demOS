/**
 * M6d mobile — sovereign content-purge over the real node (ADR 024,
 * settled ADR 043). Covers: purge write + local delete (versions and
 * the projection head), refuse-on-ingest ('rejected', terminal),
 * honored vs non-honored purgedCids sovereignty, and ledger rows that
 * cannot leak content. Every write goes through writeRecord — the
 * shared engine, no opt-out.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import { purgedCids } from '../vendor/core/records/purge';
import { _setUnlockedForTests } from '../node/account';
import { _storage, ingest } from '../node/node';
import { writeRecord } from '../node/write';
import { nodeView } from '../node/node-view';
import {
  createProposal, reportContent, moderationLedger,
  purgeFromNode, nodePurgedCids, ApiError,
} from '../node/api';

/* ------------------------------ mocks (same as api.test.ts) ------------------------------ */
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
      __map: m,
    },
  };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}
const asAccount = (a: Acct) =>
  _setUnlockedForTests({ device: a.device, accountId: a.accountId, displayName: a.accountId });

let A: Acct; let B: Acct;
let proposal: SignedObject<any>;
const PID = 'm6d-harbor-proposal';

beforeAll(async () => {
  A = await mkAcct('m6d-alice');
  B = await mkAcct('m6d-bob');
  asAccount(A);
  const p = await createProposal('global', {
    title: 'Paint the breakwater',
    description: 'Teal or coral?',
    sections: [{ title: 'Main', content: 'Paint it teal.' }],
    status: 'published',
  });
  proposal = (await nodeView().head('proposal', p.id))!;
  // A member flags it illegal — the evidence the purge route demands.
  asAccount(B);
  await reportContent(proposal.data.id, 'proposal', 'illegal');
  asAccount(A);
}, 120000);

describe('purgeFromNode — write + local delete', () => {
  it('requires an illegal report first', async () => {
    asAccount(A);
    await createProposal('global', { title: 'clean', sections: [{ title: 's', content: 'c' }] });
    await expect(purgeFromNode('m6d-unflagged', 'proposal')).rejects.toMatchObject({ code: 'invalid' });
    const clean = await createProposal('global', { title: 'c2', sections: [{ title: 's', content: 'c' }] });
    await expect(purgeFromNode(clean.id, 'proposal')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('writes the fingerprint-only record and deletes the held target', async () => {
    asAccount(A);
    const out = await purgeFromNode(proposal.data.id, 'proposal');
    expect(out.targetCid).toBe(proposal.cid);
    expect(out.sealed).toBe(false);
    // Stops holding: the record and its head are gone.
    expect(await _storage.get(proposal.cid)).toBeUndefined();
    expect(await nodeView().head('proposal', proposal.data.id)).toBeUndefined();
    // The purge record survives — and carries no content.
    const purge = await nodeView().head('content-purge',
      `content-purge|${proposal.cid}|${A.accountId}`);
    expect(purge).toBeTruthy();
    for (const f of ['title', 'body', 'content', 'description', 'reason', 'text']) {
      expect(purge!.data[f]).toBeUndefined();
    }
  });

  it('refuse on ingest: the purged cid is rejected, terminally', async () => {
    expect(await ingest(proposal)).toBe('rejected');
    expect(await _storage.get(proposal.cid)).toBeUndefined();
  });
});

describe('per-node sovereignty', () => {
  it('honors only purges authored by the account operating this node', async () => {
    asAccount(A);
    expect((await nodePurgedCids()).has(proposal.cid)).toBe(true);

    // B's own purge binds B, not this node (A operates it).
    asAccount(B);
    const other = await createProposal('global', { title: 'foreign', sections: [{ title: 's', content: 'c' }] });
    const otherHead = (await nodeView().head('proposal', other.id))!;
    await reportContent(other.id, 'proposal', 'illegal');
    await writeRecord({
      type: 'content-purge',
      id: `content-purge|${otherHead.cid}|${B.accountId}`,
      targetCid: otherHead.cid, targetType: 'proposal', targetId: other.id,
      category: 'illegal', sealed: false,
    });
    await _storage.delete(otherHead.cid);

    asAccount(A);
    const honored = await nodePurgedCids();
    expect(honored.has(otherHead.cid)).toBe(false);
    expect(honored.has(proposal.cid)).toBe(true);
    // B's set honors B's purge — sovereignty is per account.
    expect((await purgedCids(nodeView(), B.accountId)).has(otherHead.cid)).toBe(true);
  });
});

describe('ledger rows cannot leak content', () => {
  it('the purge row is a fingerprint + attribution only', async () => {
    asAccount(A);
    const ledger = await moderationLedger();
    const row = ledger.find((r: any) => r.kind === 'purge' && r.targetCid === proposal.cid);
    expect(row).toBeTruthy();
    expect(row!.authorId).toBe(A.accountId);
    expect(row!.targetType).toBe('proposal');
    for (const f of ['title', 'body', 'content', 'description', 'text']) {
      expect((row as any)[f]).toBeUndefined();
    }
    expect(row!.reason).toBeNull();
  });
});
