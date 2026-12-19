/** @jest-environment node */
import { GET } from './route';
import { verifyPeerAuth } from '@/lib/peer-auth';
import { listCandidates } from '@/lib/network/discovery';
import storage from '@/lib/hybrid-storage';
import { setContactSharing } from '@/lib/network/contact-sharing';
import { privateKeyToAccount } from 'viem/accounts';
import { PEER_AUTH_MESSAGE } from '../../../../lib/core/records/peer-auth';
jest.mock('@/lib/peer-auth', () => ({ verifyPeerAuth: jest.fn() }));
jest.mock('@/lib/network/discovery', () => ({ listCandidates: jest.fn() }));
jest.mock('@/lib/hybrid-storage', () => ({ __esModule: true, default: {
  nodeRelayIdentity: () => ({ did: 'did:ethr:0x' + 'aa'.repeat(20) }),
} }));
test('requires peer auth before revealing candidates', async () => {
  (verifyPeerAuth as jest.Mock).mockResolvedValue({ ok: false, status: 403, error: 'Peer not in allowlist' });
  const response = await GET(new Request('http://localhost/api/storage/peers'));
  expect(response.status).toBe(403);
});
test('response contains only DID, origin, and lastSeen', async () => {
  (verifyPeerAuth as jest.Mock).mockResolvedValue({ ok: true, did: 'did:ethr:peer' });
  (listCandidates as jest.Mock).mockReturnValue([
    { did: 'did:ethr:peer', origin: 'http://localhost:3151', lastSeen: 123, source: 'lan', failures: 4, secret: 'never' },
    { did: '', origin: 'http://localhost:3152', lastSeen: 124, source: 'bootstrap' },
  ]);
  const response = await GET(new Request('http://localhost/api/storage/peers'));
  expect(await response.json()).toEqual([{ did: 'did:ethr:peer', origin: 'http://localhost:3151', lastSeen: 123 }]);
});

test('supports default-on self contact, suppresses it when switched off, and keeps discovery in either state', async () => {
  const origin = 'https://volunteer.example.test';
  const did = storage.nodeRelayIdentity()!.did;
  const ordinary = { did: 'did:ethr:0x' + 'bb'.repeat(20), origin: 'http://192.0.2.4:3151', lastSeen: 123 };
  const introduction = { did: 'did:ethr:0x' + 'cc'.repeat(20), origin: 'https://introduced.example.test', lastSeen: 124, contact: true };
  const request = () => new Request('https://wrong-host.example.test/api/storage/peers', {
    headers: { 'x-demos-peer-contacts': '1' },
  });
  process.env.DEMOS_PEER_CONTACT_ORIGIN = origin;
  try {
    jest.mocked(verifyPeerAuth).mockResolvedValue({ ok: true, did: ordinary.did, trusted: false });
    jest.mocked(listCandidates).mockReturnValue([
      { ...ordinary, source: 'lan' },
      { ...introduction, contact: true as const, source: 'exchange' },
      { did, origin, lastSeen: 125, source: 'exchange' },
    ]);
    expect(await (await GET(request())).json()).toEqual([
      { did, origin, lastSeen: expect.any(Number), contact: true }, ordinary, introduction,
    ]);
    const oldPeer = new Request(request().url);
    expect(await (await GET(oldPeer)).json()).toEqual([ordinary]);
    await setContactSharing(false);
    expect(await (await GET(request())).json()).toEqual([ordinary, introduction]);
    await setContactSharing(true);
    expect(await (await GET(request())).json()).toEqual([
      { did, origin, lastSeen: expect.any(Number), contact: true }, ordinary, introduction,
    ]);
  } finally {
    const { rm } = await import('node:fs/promises');
    const { join } = await import('node:path');
    await rm(join(process.env.DEMOS_DATA_DIR!, 'peer-contact-settings.json'), { force: true });
    delete process.env.DEMOS_PEER_CONTACT_ORIGIN;
  }
});

test('a signed request still needs permission under the existing sync policy', async () => {
  const { verifyPeerAuth: realAuth } = jest.requireActual<typeof import('@/lib/peer-auth')>('@/lib/peer-auth');
  jest.mocked(verifyPeerAuth).mockImplementation(realAuth);
  jest.mocked(listCandidates).mockReturnValue([]);
  const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);
  const did = `did:ethr:${account.address.toLowerCase()}`;
  const url = 'https://volunteer.example.test/api/storage/peers';
  const oldOpen = process.env.DEMOS_OPEN_PEER_SYNC;
  process.env.DEMOS_PEER_CONTACT_ORIGIN = 'https://volunteer.example.test';
  try {
    const timestamp = Date.now();
    const signature = await account.signMessage({ message: PEER_AUTH_MESSAGE(did, timestamp, url) });
    const request = new Request(url, { headers: {
      'x-demos-peer-contacts': '1',
      'x-demos-node-did': did,
      'x-demos-node-timestamp': String(timestamp),
      'x-demos-node-signature': signature,
    } });
    process.env.DEMOS_OPEN_PEER_SYNC = '0';
    expect((await GET(request)).status).toBe(403);
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    const unsigned = new Request(url, { headers: { 'x-demos-peer-contacts': '1' } });
    expect((await GET(unsigned)).status).toBe(401);
    expect(await (await GET(request)).json()).toEqual([{
      did: storage.nodeRelayIdentity()!.did,
      origin: 'https://volunteer.example.test',
      lastSeen: expect.any(Number),
      contact: true,
    }]);
  } finally {
    if (oldOpen === undefined) delete process.env.DEMOS_OPEN_PEER_SYNC;
    else process.env.DEMOS_OPEN_PEER_SYNC = oldOpen;
    delete process.env.DEMOS_PEER_CONTACT_ORIGIN;
  }
});
