/** @jest-environment node */
// Group invites on the desktop through the real routes, storage and engine.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getServerSession } from 'next-auth/next';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { POST as createLink, GET as listRequests, PATCH as decide } from '../../api/communities/[id]/invite-links/route';
import { POST as requestJoin } from '../../api/invite/request/route';
import { GET as myJoins } from '../../api/invites/route';
import { encodeInviteLink } from '../../../lib/core/records/invite-link';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { PEER_AUTH_MESSAGE } from '@/lib/peer-auth';
import { decodeInviteLink } from '../../../lib/core/records/invite-link';
import { serverView } from '@/lib/records/server-view';
import { mkTestAccount, asAccount, seedCommunity, sessionFor, type TestAccount } from '../../test-utils/accounts';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const ONION = `${'d'.repeat(56)}.onion`;
let owner: TestAccount;
let torDir: string;
beforeAll(async () => {
  owner = await mkTestAccount('invite-owner');
  torDir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-invite-tor-'));
  fs.mkdirSync(path.join(torDir, 'onion-service'));
  fs.writeFileSync(path.join(torDir, 'onion-service', 'hostname'), `${ONION}\n`);
  process.env.DEMOS_TOR_DIR = torDir;
  process.env.DEMOS_OPEN_PEER_SYNC = '1';
});
afterAll(() => {
  delete process.env.DEMOS_TOR_DIR;
  delete process.env.DEMOS_OPEN_PEER_SYNC;
  fs.rmSync(torDir, { recursive: true, force: true });
});
const params = (id: string) => ({ params: Promise.resolve({ id }) }) as any;
const peer = privateKeyToAccount(generatePrivateKey());
const peerDid = `did:ethr:${peer.address.toLowerCase()}`;
const ask = async (body: unknown) => {
  const url = `http://${ONION}/api/invite/request`;
  const ts = Date.now();
  return (await requestJoin(new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-demos-node-did': peerDid, 'x-demos-node-timestamp': String(ts),
      'x-demos-node-signature': await peer.signMessage({ message: PEER_AUTH_MESSAGE(peerDid, ts, url) }) },
    body: JSON.stringify(body),
  }))).json();
};

it('a private link works once; the member approves; approval writes the invite', async () => {
  await seedCommunity(owner, 'inv-private', { visibility: 'private' });
  asAccount(owner);
  jest.mocked(getServerSession).mockResolvedValue(sessionFor(owner) as any);
  const made = await (await createLink(new Request('http://x'), params('inv-private'))).json();
  expect(made.public).toBe(false);
  const link = decodeInviteLink(made.link)!;
  expect(link).toMatchObject({ c: 'inv-private', p: false, o: `http://${ONION}` });
  const bea = 'did:demos:' + 'b'.repeat(64);
  expect(await ask({ token: link.t, communityId: 'inv-private', accountId: bea, displayName: 'Bea' })).toEqual({ status: 'pending' });
  expect(await ask({ token: link.t, communityId: 'inv-private', accountId: 'did:demos:' + 'c'.repeat(64), displayName: 'Cy' })).toEqual({ status: 'used' });
  const { requests } = await (await listRequests(new Request('http://x'), params('inv-private'))).json();
  expect(requests).toEqual([expect.objectContaining({ request: expect.objectContaining({ accountId: bea, displayName: 'Bea', status: 'pending' }) })]);
  const res = await decide(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ token: link.t, approve: true }) }), params('inv-private'));
  expect(res.status).toBe(200);
  expect((await serverView.head('invite', `inv-private|${bea}`))?.data?.status).toBe('active');
  expect(await ask({ token: link.t, communityId: 'inv-private', accountId: bea, displayName: 'Bea' })).toEqual({ status: 'approved' });
});

it('a public link has no token; unsigned requests are refused', async () => {
  await seedCommunity(owner, 'inv-public', {});
  asAccount(owner);
  jest.mocked(getServerSession).mockResolvedValue(sessionFor(owner) as any);
  const made = await (await createLink(new Request('http://x'), params('inv-public'))).json();
  expect(decodeInviteLink(made.link)).toEqual({ c: 'inv-public', n: 'inv-public', p: true, o: `http://${ONION}` });
  const unsigned = await requestJoin(new Request(`http://${ONION}/api/invite/request`, { method: 'POST', body: '{}' }));
  expect(unsigned.status).toBe(401);
});

it('the shared link is a demos.us.com/join web address with a message that explains it', async () => {
  await seedCommunity(owner, 'inv-web', {});
  asAccount(owner);
  jest.mocked(getServerSession).mockResolvedValue(sessionFor(owner) as any);
  const made = await (await createLink(new Request('http://x'), params('inv-web'))).json();
  expect(made.link.startsWith('https://demos.us.com/join#demos-invite:')).toBe(true);
  expect(made.message).toContain(made.link);
  expect(made.message).toMatch(/Join with an invite/);
});

describe('approved requests become memberships without a button press (owner, 2026-12-21)', () => {
  const joinsFile = () => path.join(process.env.DEMOS_DATA_DIR || '.data', 'invite-joins.json');
  const attempt = (c: string, status: string, t = 'ab'.repeat(16)) =>
    ({ link: { c, n: c, p: false, t, o: `http://${ONION}` }, at: Date.now(), status });

  it('joins once the invite has arrived, reports it once, and never before', async () => {
    const ana = await mkTestAccount('invite-ana');
    await seedCommunity(owner, 'inv-auto', { visibility: 'private' });
    fs.writeFileSync(joinsFile(), JSON.stringify([attempt('inv-auto', 'approved')]));
    asAccount(ana);
    jest.mocked(getServerSession).mockResolvedValue(sessionFor(ana) as any);
    // No invite record yet: the attempt waits, nothing is written.
    let body = await (await myJoins()).json();
    expect(body.joins[0].status).toBe('approved');
    expect(body.joined).toEqual([]);
    expect((await communityStorage.get('inv-auto'))?.memberIds).not.toContain(ana.accountId);
    // The inviter's approval (the invite record) arrives: this device joins by itself.
    asAccount(owner);
    await communityStorage.invite('inv-auto', ana.accountId);
    asAccount(ana);
    body = await (await myJoins()).json();
    expect(body.joins[0].status).toBe('joined');
    expect(body.joined).toEqual([{ communityId: 'inv-auto', name: 'inv-auto' }]);
    expect((await communityStorage.get('inv-auto'))?.memberIds).toContain(ana.accountId);
    body = await (await myJoins()).json();
    expect(body.joined).toEqual([]);
  });

  it('declined, used and expired requests never join', async () => {
    const bo = await mkTestAccount('invite-bo');
    await seedCommunity(owner, 'inv-no', { visibility: 'private' });
    asAccount(owner);
    await communityStorage.invite('inv-no', bo.accountId);
    fs.writeFileSync(joinsFile(), JSON.stringify(['declined', 'used', 'expired'].map((st, i) => attempt('inv-no', st, String(i).repeat(32)))));
    asAccount(bo);
    jest.mocked(getServerSession).mockResolvedValue(sessionFor(bo) as any);
    const body = await (await myJoins()).json();
    expect(body.joined).toEqual([]);
    expect((await communityStorage.get('inv-no'))?.memberIds).not.toContain(bo.accountId);
  });

  it('a public link joins as soon as the group is on this device', async () => {
    const cy = await mkTestAccount('invite-cy');
    await seedCommunity(owner, 'inv-open', {});
    fs.writeFileSync(joinsFile(), '[]');
    asAccount(cy);
    jest.mocked(getServerSession).mockResolvedValue(sessionFor(cy) as any);
    const { POST: redeem } = await import('../../api/invites/route');
    const code = encodeInviteLink({ c: 'inv-open', n: 'Open', p: true, o: `http://${ONION}` });
    await redeem(new Request('http://x', { method: 'POST', body: JSON.stringify({ link: `https://demos.us.com/join#${code}` }) }));
    const body = await (await myJoins()).json();
    expect(body.joined).toEqual([{ communityId: 'inv-open', name: 'Open' }]);
    expect((await communityStorage.get('inv-open'))?.memberIds).toContain(cy.accountId);
  });
});
