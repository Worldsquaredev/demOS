import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { getServerSession } from 'next-auth/next';
import hybridStorage from '@/lib/hybrid-storage';
import { PEER_AUTH_MESSAGE } from '@/lib/peer-auth';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { institutionStorage, saveInstitution, removeInstitution } from '@/lib/community-delivery-service';
import { writeRecord } from '@/lib/records/write';
import { institutionStorage as legacyInstitutions, communitySubmissionStorage as legacySubmissions } from '@/lib/community-submissions';
import { serverView } from '@/lib/records/server-view';
import { automaticSubmissionPlan } from '../../../lib/core/community-delivery';
import { validateRecord } from '../../../lib/core/records/engine';
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '@/test-utils/accounts';
import { POST, GET } from './route';
import { GET as detail } from './[id]/route';
import { POST as vote } from './[id]/vote/route';
import { POST as mark } from './[id]/mark-submitted/route';
import { GET as download } from './[id]/package/route';
import { GET as institutions, POST as add } from '../communities/[id]/institutions/route';
import { PATCH as edit, DELETE as remove } from '../communities/[id]/institutions/[instId]/route';
import { POST as createProposal } from '../proposals/route';
import { GET as readProposal } from '../proposals/[id]/route';
import { saveInstitution as saveLegacyInstitution, suggestSubmission as suggestLegacySubmission,
  voteOnSubmission as voteOnLegacySubmission } from '@/lib/community-submissions';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
const accounts = new Map<string, TestAccount>();
const asUser = (id: string | null) => {
  if (id && accounts.has(id)) asAccount(accounts.get(id)!);
  (getServerSession as jest.Mock).mockResolvedValue(id ? { user: { id } } : null);
};
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method = 'GET', body?: unknown, query = '') => new Request(`http://localhost/api/submissions${query}`, {
  method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
});
let sequence = 0;
async function fixture() {
  const id = `route-submission-${++sequence}`;
  const owner = await mkTestAccount(`${id}-alice`), member = await mkTestAccount(`${id}-bob`);
  accounts.set(owner.accountId, owner); accounts.set(member.accountId, member);
  const members = [owner.accountId, member.accountId];
  await seedCommunity(owner, id, { members: [member] });
  asUser(members[0]);
  const response = await add(req('POST', { name: 'Synthetic council', deliveryType: 'manual', target: 'Office' }), ctx(id));
  expect(response.status).toBe(200);
  const institution = await response.json();
  const pollId = `${id}-poll`;
  await writeRecord({ type: 'poll', pollType: 'SINGLE_CHOICE', id: pollId, communityId: id, title: 'Synthetic vote', status: 'PUBLISHED', isPublic: true,
    anonymous: false, createdById: owner.accountId, eligibleVoterIds: members, endDate: '2020-01-01', options: [{ id: 'for', text: 'For' }, { id: 'against', text: 'Against' }] });
  const body = { communityId: id, sourceType: 'poll', sourceId: pollId, institutionId: institution.id };
  return { id, members, institution, pollId, body };
}

test('suggest/list/detail enforce membership and source completion; votes change, tally and delivery audit', async () => {
  const f = await fixture();
  asUser(null);
  expect((await POST(req('POST', f.body))).status).toBe(401);
  asUser('synthetic-outsider');
  expect((await POST(req('POST', f.body))).status).toBe(403);
  expect((await GET(req('GET', undefined, `?communityId=${f.id}`))).status).toBe(403);
  asUser(f.members[0]);
  await pollStorage.update(f.pollId, { status: 'PUBLISHED', endDate: '2099-01-01' });
  expect((await POST(req('POST', f.body))).status).toBe(400);
  await pollStorage.update(f.pollId, { status: 'CLOSED' });
  expect((await POST(req('POST', { ...f.body, communityId: 'wrong' }))).status).toBe(400);
  const createdResponse = await POST(req('POST', f.body));
  expect(createdResponse.status).toBe(200);
  const created = await createdResponse.json();
  const c = ctx(created.id);
  expect((await mark(req('POST', {}), c)).status).toBe(409);
  expect((await download(req(), c)).status).toBe(409);
  expect((await vote(req('POST', { approve: false }), c)).status).toBe(200);
  const changed = await (await vote(req('POST', { approve: true }), c)).json();
  expect(changed.votes).toHaveLength(1);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(created.voteEndsAt) + 1000);
  try {
    expect((await (await detail(req(), c)).json()).status).toBe('approved');
    expect((await vote(req('POST', { approve: true }), c)).status).toBe(409);
    const packageResponse = await download(req(), c);
    expect(packageResponse.headers.get('Content-Type')).toContain('text/markdown');
    expect(await packageResponse.text()).toContain('Synthetic vote');
    asUser('synthetic-outsider');
    expect((await detail(req(), c)).status).toBe(403);
    expect((await download(req(), c)).status).toBe(403);
    expect((await mark(req('POST', {}), c)).status).toBe(403);
    asUser(f.members[1]);
    expect((await mark(req('POST', { note: 'Not the proposer' }), c)).status).toBe(403);
    asUser(f.members[0]);
    const delivered = await (await mark(req('POST', { note: 'Synthetic manual delivery' }), c)).json();
    expect(delivered).toMatchObject({ status: 'submitted', submittedById: f.members[0], deliveryNote: 'Synthetic manual delivery' });
    expect(delivered.submittedAt).toBeTruthy();
    expect((await (await GET(req('GET', undefined, `?communityId=${f.id}`))).json())[0].status).toBe('submitted');
  } finally { clock.mockRestore(); }
});

test('replays an original signed package after later destination changes without rewriting its snapshot', async () => {
  const f = await fixture();
  const created = await (await POST(req('POST', f.body))).json();
  const original = (await serverView.head('submission', created.id))!;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(original.timestamp + 10000);
  try {
    await saveInstitution(f.id, f.members[0], { name: 'Later office', deliveryType: 'manual', target: 'A later address' }, f.institution.id);
    const replayView = { ...serverView, versions: (type: string, id: string) => type === 'submission' && id === created.id
      ? Promise.resolve([]) : serverView.versions(type, id) };
    expect(await validateRecord(original, replayView)).toEqual({ ok: true });
    expect((await serverView.head('submission', created.id))!.data.institutionSnapshot.target).toBe('Office');
  } finally { clock.mockRestore(); }
});

test('institution CRUD authorization and soft removal', async () => {
  const f = await fixture();
  const c = { params: Promise.resolve({ id: f.id, instId: f.institution.id }) };
  asUser('synthetic-outsider');
  expect((await institutions(req(), ctx(f.id))).status).toBe(403);
  expect((await add(req('POST', {}), ctx(f.id))).status).toBe(403);
  expect((await edit(req('PATCH', { name: 'No' }), c)).status).toBe(403);
  expect((await remove(req('DELETE'), c)).status).toBe(403);
  asUser(f.members[1]);
  expect((await edit(req('PATCH', { name: 'Renamed council' }), c)).status).toBe(200);
  expect((await remove(req('DELETE'), c)).status).toBe(200);
  expect((await institutionStorage.get(f.institution.id)).active).toBe(false);
  expect(await (await institutions(req(), ctx(f.id))).json()).toEqual([]);
});

test('fresh peer accepts signed handoff records, including a legacy submission updated by another member', async () => {
  const f = await fixture();
  const institution = await saveLegacyInstitution(f.id, f.members[0], {
    name: 'Legacy destination', deliveryType: 'manual', target: 'Office',
  });
  const input = { ...f.body, institutionId: institution.id };
  const legacy = await suggestLegacySubmission(f.members[0], input);
  const canonicalResponse = await POST(req('POST', f.body));
  expect(canonicalResponse.status).toBe(200);
  const canonical = await canonicalResponse.json();
  asUser(f.members[1]);
  await voteOnLegacySubmission(legacy.id, f.members[1], true);
  expect((await vote(req('POST', { approve: true }), ctx(canonical.id))).status).toBe(200);

  const records = (await hybridStorage.queryRaw<any>({})).filter(({ data }) =>
    data.id === f.id || data.communityId === f.id || data.submissionId === canonical.id ||
    (data.type === 'sigchain-link' && f.members.includes(data.accountId)));
  const handoff = records.filter(({ data }) =>
    ['institution', 'submission', 'submission-vote', 'community-institution', 'community-submission'].includes(data.type));
  expect(handoff).toHaveLength(6);
  const expectedAuthors = new Map([
    ['institution', [f.members[0]]], ['submission', [f.members[0]]], ['submission-vote', [f.members[1]]],
    ['community-institution', [f.members[0]]], ['community-submission', f.members],
  ]);
  for (const [type, authors] of expectedAuthors) {
    expect(handoff.filter(r => r.data.type === type).map(r => r.data.authorId).sort()).toEqual([...authors].sort());
  }

  const peer = privateKeyToAccount(generatePrivateKey());
  const did = `did:ethr:${peer.address.toLowerCase()}`;
  const url = 'http://127.0.0.1:3191/api/storage/sync';
  const g = globalThis as typeof globalThis & { __demosStorage?: unknown; __demosKeystore?: unknown };
  const { __demosStorage: storage, __demosKeystore: keystore } = g;
  const dataDir = process.env.DEMOS_DATA_DIR;
  const trusted = process.env.DEMOS_TRUSTED_PEERS;
  const receiverDir = await mkdtemp(join(tmpdir(), 'demos-handoff-peer-'));
  await hybridStorage._waitForPendingDrainsForTests();
  try {
    delete g.__demosStorage;
    delete g.__demosKeystore;
    process.env.DEMOS_DATA_DIR = receiverDir;
    process.env.DEMOS_TRUSTED_PEERS = did;
    await jest.isolateModulesAsync(async () => {
      const { POST: sync } = await import('../storage/sync/route');
      const { default: receiver } = await import('@/lib/hybrid-storage');
      expect(await receiver.queryRaw({})).toEqual([]);
      const timestamp = Date.now();
      const signature = await peer.signMessage({ message: PEER_AUTH_MESSAGE(did, timestamp, url) });
      const response = await sync(new Request(url, {
        method: 'POST', body: JSON.stringify({ objects: records }),
        headers: { 'content-type': 'application/json', 'x-demos-node-did': did,
          'x-demos-node-timestamp': String(timestamp), 'x-demos-node-signature': signature },
      }));
      expect(response.status).toBe(200);
      expect(Object.values((await response.json()).rejectedReasons)).not.toContain('unauthorized');
      await receiver._waitForPendingDrainsForTests();
      const received = await Promise.all(handoff.map(record => receiver.get(record.cid)));
      expect(received.flatMap((record, index) => record ? [] : [handoff[index].data.type])).toEqual([]);
      expect(received).toEqual(JSON.parse(JSON.stringify(handoff)));
    });
  } finally {
    g.__demosStorage = storage;
    g.__demosKeystore = keystore;
    if (dataDir === undefined) delete process.env.DEMOS_DATA_DIR;
    else process.env.DEMOS_DATA_DIR = dataDir;
    if (trusted === undefined) delete process.env.DEMOS_TRUSTED_PEERS;
    else process.env.DEMOS_TRUSTED_PEERS = trusted;
  }
});

test('legacy institutions bridge without overwriting history or reviving a deactivated destination; old approvals stay read-only', async () => {
  const f = await fixture();
  const legacyId = `legacy-institution-${f.id}`;
  await legacyInstitutions.save({ id: legacyId, communityId: f.id, name: 'Historical council', deliveryType: 'manual', target: 'Old office', active: true, createdById: f.members[0], createdAt: new Date().toISOString() } as any);
  const suggested = await POST(req('POST', { ...f.body, institutionId: legacyId }));
  expect(suggested.status).toBe(200);
  expect((await serverView.head('institution', legacyId))?.data).toMatchObject({ id: legacyId, name: 'Historical council' });
  await removeInstitution(f.id, f.members[0], legacyId);
  expect((await legacyInstitutions.get(legacyId)).active).toBe(true);
  expect((await (await institutions(req(), ctx(f.id))).json()).some((i: any) => i.id === legacyId)).toBe(false);
  const historicalId = `legacy-submission-${f.id}`;
  await legacySubmissions.save({ id: historicalId, communityId: f.id, institutionId: legacyId, sourceType: 'poll', sourceId: f.pollId, title: 'Historical decision', status: 'approved',
    suggestedById: f.members[0], electorate: f.members, votes: [{ userId: f.members[1], approve: true }], seconds: [f.members[0]], createdAt: new Date().toISOString(),
    content: { fullText: 'Historical decision text', results: { outcome: 'Stored result', ballotsCast: 1, eligibleCount: 2, turnoutPercent: 50, options: [] } } } as any);
  expect(await (await detail(req(), ctx(historicalId))).json()).toMatchObject({ legacyReadOnly: true, status: 'approved' });
  expect((await vote(req('POST', { approve: false }), ctx(historicalId))).status).toBe(404);
  expect(await (await download(req(), ctx(historicalId))).text()).toContain('Historical decision text');
  expect(await serverView.head('submission-vote', `${historicalId}|${f.members[1]}`)).toBeUndefined();
});

test('new desktop tags use the same canonical ids validated on Android', async () => {
  const f = await fixture();
  const response = await createProposal(req('POST', { title: 'A canonically tagged proposal', communityId: f.id, tags: ['Cross Device Tag'] }));
  expect(response.status).toBe(201);
  const proposal = await response.json();
  const saved = await proposalStorage.get(proposal.id);
  expect(saved.tagIds).toEqual(['cross-device-tag']);
  expect((await serverView.head('tag', 'cross-device-tag'))?.data.slug).toBe('cross-device-tag');
});

test('autoSubmitTo validates and persists; real proposal read hook creates one approved package only', async () => {
  const f = await fixture();
  expect((await createProposal(req('POST', { title: 'Synthetic', communityId: f.id, autoSubmitTo: 'missing' }))).status).toBe(400);
  await removeInstitution(f.id, f.members[0], f.institution.id);
  expect((await createProposal(req('POST', { title: 'Synthetic', communityId: f.id, autoSubmitTo: f.institution.id }))).status).toBe(400);
  const institution = await saveInstitution(f.id, f.members[0], { name: 'Replacement council', deliveryType: 'manual', target: 'Office' });
  const createdResponse = await createProposal(req('POST', { title: 'Synthetic proposal', communityId: f.id, autoSubmitTo: institution.id }));
  expect(createdResponse.status).toBe(201);
  const proposal = await createdResponse.json();
  expect((await proposalStorage.get(proposal.id)).autoSubmitTo).toBe(institution.id);
  await proposalStorage.update(proposal.id, { status: 'published' });
  asUser(f.members[1]);
  await writeRecord({ type: 'second', id: `${proposal.id}|${f.members[1]}`, proposalId: proposal.id, active: true });
  asUser(f.members[0]);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86400000);
  try {
    await pollStorage.update(f.pollId, { proposalId: proposal.id, status: 'PUBLISHED', endDate: '2099-01-01' });
    expect((await readProposal(req(), ctx(proposal.id))).status).toBe(200);
    expect((await serverView.heads('submission', d => d.sourceId === proposal.id))).toHaveLength(0);
    await writeRecord({ type: 'ballot', id: `${f.pollId}|${f.members[0]}`, pollId: f.pollId, selections: ['for'] });
    await pollStorage.update(f.pollId, { status: 'CLOSED', endDate: new Date(Date.now()).toISOString() });
    const plan = await automaticSubmissionPlan(serverView, proposal.id, f.members[0]);
    expect(plan).not.toBeNull();
    for (const patch of [
      { content: { ...plan!.content, fullText: 'Text outside the approved proposal' } },
      { institutionSnapshot: { ...plan!.institutionSnapshot, target: 'Unapproved destination' } },
      { electorate: [] },
    ]) await expect(writeRecord({ ...plan!, ...patch, type: 'submission' })).rejects.toMatchObject({ reason: 'submission-snapshot-mismatch' });
    await readProposal(req(), ctx(proposal.id));
    await readProposal(req(), ctx(proposal.id));
    const submissions = await serverView.heads('submission', d => d.sourceId === proposal.id);
    expect(submissions).toHaveLength(1);
    expect(submissions[0].data).toMatchObject({ status: 'approved', automatic: true });
  } finally { clock.mockRestore(); }
});
