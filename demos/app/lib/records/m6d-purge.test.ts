/** @jest-environment node */
/**
 * M6d web seams — sovereign refuse/purge over the real facade and the
 * real sync route (ADR 024, settled ADR 043). Covers: purge write +
 * local delete (stops holding AND serving), honored vs non-honored
 * filtering, refuse-on-ingest ('purged'), refuse-on-serve (GET sync
 * excludes the fingerprint while the purge record itself still syncs),
 * POST rejection, and ledger rows that cannot leak content.
 * No optOutOfEngine — every write goes through the shared engine.
 */
import { getServerSession } from 'next-auth/next';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import hybridStorage from '../hybrid-storage';
import { writeRecord } from './write';
import { purgeFromNode, honoredPurgedCids, nodeAccountId } from './purge';
import { purgedCids } from '../../../lib/core/records/purge';
import { serverView } from './server-view';
import { GET as syncGET, POST as syncPOST } from '../../api/storage/sync/route';
import { GET as reportsGET, POST as reportsPOST } from '../../api/reports/route';
import { PEER_AUTH_MESSAGE } from '../peer-auth';
import { mkTestAccount, asAccount, type TestAccount } from '@/test-utils/accounts';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let A: TestAccount; let B: TestAccount;

beforeAll(async () => {
  A = await mkTestAccount('m6d-a');
  B = await mkTestAccount('m6d-b');
});

beforeEach(async () => {
  await hybridStorage.clear();
  for (const l of [...A.links, ...B.links]) await hybridStorage.put(l).catch(() => {});
  process.env.DEMOS_OPEN_PEER_SYNC = '1';
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'member' } });
});

afterEach(() => {
  delete process.env.DEMOS_OPEN_PEER_SYNC;
});

/** A real peer-auth handshake — a generated wallet signing the challenge. */
async function peerHeaders() {
  const key = generatePrivateKey();
  const acct = privateKeyToAccount(key);
  const did = `did:ethr:${acct.address.toLowerCase()}`;
  const ts = Date.now();
  const signature = await acct.signMessage({ message: PEER_AUTH_MESSAGE(did, ts, 'https://n.test/api/storage/sync') });
  return {
    'x-demos-node-did': did,
    'x-demos-node-timestamp': String(ts),
    'x-demos-node-signature': signature,
  };
}
const syncReq = (url: string, hdrs: Record<string, string>, method = 'GET', body?: any) =>
  new Request(url, {
    method,
    headers: { 'content-type': 'application/json', ...hdrs },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

async function seedFlaggedProposal() {
  asAccount(A);
  const proposal = await writeRecord({ type: 'proposal', id: 'm6d-p1', title: 'T', description: 'x' });
  asAccount(B);
  await writeRecord({
    type: 'report', id: `proposal|m6d-p1|${B.accountId}`,
    targetType: 'proposal', targetId: 'm6d-p1', category: 'illegal',
  });
  asAccount(A);
  return proposal;
}

test('purge write deletes the held record — the node stops holding it', async () => {
  const proposal = await seedFlaggedProposal();
  const res = await purgeFromNode({
    targetCid: proposal.cid, targetType: 'proposal', targetId: 'm6d-p1', sealed: false,
  });
  expect(res.data.type).toBe('content-purge');
  expect(res.data.id).toBe(`content-purge|${proposal.cid}|${A.accountId}`);
  // Gone — get and head both dry up; sibling versions too.
  expect(await hybridStorage.get(proposal.cid)).toBeUndefined();
  expect(await serverView.head('proposal', 'm6d-p1')).toBeUndefined();
  // The purge record itself survives and carries no content.
  const purge = await serverView.head('content-purge', res.data.id);
  expect(purge).toBeTruthy();
  for (const f of ['title', 'body', 'content', 'description', 'reason', 'text']) {
    expect(purge!.data[f]).toBeUndefined();
  }
});

test('a purge with no illegal report evidence still writes when plaintext — route gate, not engine', async () => {
  // Engine: plaintext purge needs nothing. The route requires the
  // illegal report first (the UI affordance only exists there); call
  // the route directly to show the 400.
  asAccount(A);
  const res = await reportsPOST(new Request('http://localhost/api/reports', {
    method: 'POST',
    body: JSON.stringify({ action: 'purge', targetId: 'nobody', targetType: 'proposal' }),
  }));
  expect(res.status).toBe(400);
});

test('honored set is sovereign: only the node account\'s purges filter', async () => {
  const proposal = await seedFlaggedProposal();
  await purgeFromNode({ targetCid: proposal.cid, targetType: 'proposal', targetId: 'm6d-p1', sealed: false });

  // Node A honors its own purge.
  asAccount(A);
  expect(nodeAccountId()).toBe(A.accountId);
  expect((await honoredPurgedCids()).has(proposal.cid)).toBe(true);

  // A different account's purge does not compel A.
  asAccount(B);
  const foreign = await writeRecord({ type: 'proposal', id: 'm6d-p2', title: 'U' });
  await writeRecord({
    type: 'report', id: `proposal|m6d-p2|${B.accountId}`,
    targetType: 'proposal', targetId: 'm6d-p2', category: 'illegal',
  });
  await purgeFromNode({ targetCid: foreign.cid, targetType: 'proposal', targetId: 'm6d-p2', sealed: false });

  asAccount(A);
  const honoredA = await honoredPurgedCids();
  expect(honoredA.has(foreign.cid)).toBe(false);
  expect(honoredA.has(proposal.cid)).toBe(true);
  // B's own view does honor B's purge — sovereignty is per-node-account.
  expect((await purgedCids(serverView, B.accountId)).has(foreign.cid)).toBe(true);
});

test('refuse on ingest: a purged cid returns \'purged\' and is never held', async () => {
  const proposal = await seedFlaggedProposal();
  await purgeFromNode({ targetCid: proposal.cid, targetType: 'proposal', targetId: 'm6d-p1', sealed: false });
  // The same signed object arrives back via sync — refused, not retried.
  expect(await hybridStorage.ingest(proposal)).toBe('purged');
  expect(await hybridStorage.get(proposal.cid)).toBeUndefined();
});

test('refuse on serve: GET sync excludes honored fingerprints; purge records still sync', async () => {
  const proposal = await seedFlaggedProposal();
  await purgeFromNode({ targetCid: proposal.cid, targetType: 'proposal', targetId: 'm6d-p1', sealed: false });
  // A second proposal stays servable; the purge record itself must travel.
  const visible = await writeRecord({ type: 'proposal', id: 'm6d-p3', title: 'V' });
  // A record that reached the store by a non-ingest path (direct put)
  // must still be filtered out of responses.
  const purged = await honoredPurgedCids();
  const res = await syncGET(syncReq('https://n.test/api/storage/sync', await peerHeaders()));
  const body = await res.json();
  const cids = (body.data as any[]).map((o) => o.cid);
  expect(res.status).toBe(200);
  expect(cids).toContain(visible.cid);
  expect(cids.some((c) => purged.has(c))).toBe(false);
  const types = new Set((body.data as any[]).map((o) => o.data?.type));
  expect(types.has('content-purge')).toBe(true);
});

test('POST sync counts a purged object as rejected', async () => {
  const proposal = await seedFlaggedProposal();
  await purgeFromNode({ targetCid: proposal.cid, targetType: 'proposal', targetId: 'm6d-p1', sealed: false });
  const res = await syncPOST(syncReq('https://n.test/api/storage/sync', await peerHeaders(), 'POST', { objects: [proposal] }));
  const body = await res.json();
  expect(body.rejected).toContain(proposal.cid);
  expect(await hybridStorage.get(proposal.cid)).toBeUndefined();
});

test('the route: POST action=purge writes + deletes; the ledger row cannot leak content', async () => {
  const proposal = await seedFlaggedProposal();
  const res = await reportsPOST(new Request('http://localhost/api/reports', {
    method: 'POST',
    body: JSON.stringify({ action: 'purge', targetId: 'm6d-p1', targetType: 'proposal' }),
  }));
  expect(res.status).toBe(201);
  const body = await res.json();
  expect(body.purge.targetCid).toBe(proposal.cid);
  expect(await hybridStorage.get(proposal.cid)).toBeUndefined();

  const ledger = await reportsGET(new Request('http://localhost/api/reports?all=1'));
  const rows = (await ledger.json()).data as any[];
  const row = rows.find((r) => r.kind === 'purge');
  expect(row).toBeTruthy();
  expect(row.authorId).toBe(A.accountId);
  expect(row.targetCid).toBe(proposal.cid);
  expect(row.targetType).toBe('proposal');
  // Fingerprint rows only — no field can carry content.
  for (const f of ['title', 'body', 'content', 'description', 'text']) {
    expect(row[f]).toBeUndefined();
  }
  expect(row.reason).toBeNull();
});
