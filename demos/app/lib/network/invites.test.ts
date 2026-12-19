/** @jest-environment node */
// Group invites on the desktop through the real routes, storage and engine.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getServerSession } from 'next-auth/next';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { POST as createLink, GET as listRequests, PATCH as decide } from '../../api/communities/[id]/invite-links/route';
import { POST as requestJoin } from '../../api/invite/request/route';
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
