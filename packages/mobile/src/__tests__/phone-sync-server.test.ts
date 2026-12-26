/**
 * ADR 084: the phone answers sync requests (over Tor and the local network).
 * Handler level (relay-server) and node level (what a phone serves and
 * accepts), without the native server.
 */
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { PEER_AUTH_MESSAGE } from '../vendor/core/records/peer-auth';
import { handleRelayRequest, _rateReset } from '../node/relay-server';

jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => null,
  EventEmitter: class { addListener() { return { remove() {} }; } },
}));
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => { store.set(k, v); },
    removeItem: async (k: string) => { store.delete(k); },
    getAllKeys: async () => [...store.keys()],
    multiRemove: async (ks: string[]) => { for (const k of ks) store.delete(k); },
  } };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }));
jest.mock('../node/voting-duty', () => ({ startVotingDuty: () => null }));

const HOST = `${'a'.repeat(56)}.onion`;
const peerPriv = generatePrivateKey();
const peerDid = `did:ethr:${privateKeyToAccount(peerPriv).address.toLowerCase()}`;
const signed = async (path: string, host = HOST) => {
  const ts = Date.now();
  const sig = await privateKeyToAccount(peerPriv).signMessage({ message: PEER_AUTH_MESSAGE(peerDid, ts, `http://${host}${path.split('?')[0]}`) });
  return { did: peerDid, ts: String(ts), sig };
};
const ev = (method: string, path: string, extra: Record<string, unknown> = {}) =>
  ({ id: 'x', method, path, host: HOST, did: null, ts: null, sig: null, body: '', remoteAddress: '127.0.0.1', ...extra }) as any;

describe('sync endpoints on the phone (handler)', () => {
  const sync = {
    page: jest.fn(async (after: number, limit: number) => ({ data: [], nextSeq: after, limit })),
    receive: jest.fn(async (objects: unknown[], source: string) => ({ stored: objects.length, source })),
    peers: jest.fn(async () => [{ did: 'did:ethr:0x1', origin: `http://${'b'.repeat(56)}.onion`, lastSeen: 1 }]),
  };
  const deps = { identity: () => null, authHeaders: async () => ({}), ingest: async () => 'stored', sync } as any;
  beforeEach(() => { _rateReset(); jest.clearAllMocks(); });

  it('refuses requests without a valid peer signature', async () => {
    expect((await handleRelayRequest(ev('GET', '/api/storage/sync?afterSeq=0'), deps)).status).toBe(401);
    const wrongHost = await signed('/api/storage/sync', 'other.onion');
    expect((await handleRelayRequest(ev('GET', '/api/storage/sync?afterSeq=0', wrongHost), deps)).status).toBe(401);
    expect(sync.page).not.toHaveBeenCalled();
  });

  it('serves a page from the cursor, at most 200 records', async () => {
    const r = await handleRelayRequest(ev('GET', '/api/storage/sync?limit=500&afterSeq=7', await signed('/api/storage/sync')), deps);
    expect(r.status).toBe(200);
    expect(sync.page).toHaveBeenCalledWith(7, 200);
  });

  it('accepts a pushed batch and names the sender', async () => {
    const body = JSON.stringify({ objects: [{ cid: 'c1' }, { cid: 'c2' }] });
    const r = await handleRelayRequest(ev('POST', '/api/storage/sync', { ...(await signed('/api/storage/sync')), body }), deps);
    expect(r).toEqual({ status: 200, body: { stored: 2, source: peerDid } });
    const bad = await handleRelayRequest(ev('POST', '/api/storage/sync', { ...(await signed('/api/storage/sync')), body: '{"x":1}' }), deps);
    expect(bad.status).toBe(400);
  });

  it('answers peer exchange', async () => {
    const r = await handleRelayRequest(ev('GET', '/api/storage/peers', await signed('/api/storage/peers')), deps);
    expect(r.status).toBe(200);
    expect(r.body).toEqual([expect.objectContaining({ did: 'did:ethr:0x1' })]);
  });

  it('a build without the sync deps still answers 404 for sync', async () => {
    const r = await handleRelayRequest(ev('GET', '/api/storage/sync', await signed('/api/storage/sync')), { ...deps, sync: undefined });
    expect(r.status).toBe(404);
  });
});

describe('what the phone serves and accepts (node)', () => {
  let node: typeof import('../node/node');
  let account: any;
  beforeAll(async () => {
    jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
    node = require('../node/node');
    const { createAccount } = require('../vendor/core/identity');
    const { _setUnlockedForTests } = require('../node/account');
    account = await createAccount({ label: 'Phone server fixture', platform: 'android' });
    await node._storage.put(account.genesis as any);
    _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Phone server fixture' });
  });

  it('serves its records in receive order with a cursor, store identity and receive seqs', async () => {
    await node.writeTestNote();
    const page: any = await node.serveSyncPage(0, 200);
    expect(page.data.length).toBeGreaterThanOrEqual(2);
    expect(page.data[0].cid).toBe(account.genesis.cid);
    expect(page.data.every((o: any, i: number) => i === 0 || o.recvSeq > page.data[i - 1].recvSeq)).toBe(true);
    expect(typeof page.storeId).toBe('string');
    const after: any = await node.serveSyncPage(page.nextSeq, 200);
    expect(after.data).toEqual([]);
  });

  it('stores a validly signed record pushed by another device, and refuses a tampered one', async () => {
    const { createAccount } = require('../vendor/core/identity');
    const other = await createAccount({ label: 'Other phone', platform: 'android' });
    const ok: any = await node.receiveSyncPush([other.genesis], 'did:ethr:0xpeer');
    expect(ok.stored).toBe(1);
    expect(await node._storage.get(other.genesis.cid)).toBeDefined();
    const tampered = { ...other.genesis, data: { ...other.genesis.data, label: 'changed' } };
    const bad: any = await node.receiveSyncPush([tampered], 'did:ethr:0xpeer');
    expect(bad.stored).toBe(0);
    expect(bad.rejected.length).toBe(1);
  });

  it('lists itself in peer exchange only once it has an onion address', async () => {
    const peers = await node.servePeers(true) as any[];
    expect(peers.some((p) => p.did === `did:ethr:${account.device.address.toLowerCase()}`)).toBe(false);
  });
});

describe('network key (ADR 085): nothing over Tor reveals the device or account', () => {
  const ONION = `http://${'c'.repeat(56)}.onion`;
  let node: typeof import('../node/node');
  let account: any;
  const mockEnsure: boolean[] = [];
  beforeAll(async () => {
    jest.resetModules();
    jest.doMock('../node/tor', () => ({
      startTor: async () => true,
      ensureTor: async (publish: boolean) => { mockEnsure.push(publish); },
      torStatus: async () => ({ running: true, bootstrap: 100, socksPort: 43184, onion: ONION, error: null }),
      isOnionOrigin: (u: string) => /\.onion(\/|$)/.test(u),
      torRequest: async () => { throw new Error('offline in tests'); },
    }));
    jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
    node = require('../node/node');
    const { createAccount } = require('../vendor/core/identity');
    const { _setUnlockedForTests } = require('../node/account');
    account = await createAccount({ label: 'Network key fixture', platform: 'android' });
    await node._storage.put(account.genesis as any);
    _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Network key fixture' });
  });

  it('the network key is stable and is not the device key', async () => {
    const a = await node.networkSigner();
    const b = await node.networkSigner();
    expect(a.did).toBe(b.did);
    expect(a.did).toMatch(/^did:ethr:0x[0-9a-f]{40}$/);
    expect(a.did).not.toBe(`did:ethr:${account.device.address.toLowerCase()}`);
  });

  it('requests to onion addresses are signed with the network key; LAN requests with the device key', async () => {
    const net = await node.networkSigner();
    expect((await node.peerAuthHeaders(`${ONION}/api/storage/sync`))['x-demos-node-did']).toBe(net.did);
    expect((await node.peerAuthHeaders('http://192.168.0.26:43180/api/storage/sync'))['x-demos-node-did'])
      .toBe(`did:ethr:${account.device.address.toLowerCase()}`);
  });

  it('peer exchange lists this phone by onion address under the network key only', async () => {
    const peers = await node.servePeers(true) as any[];
    expect(peers[0]).toMatchObject({ did: (await node.networkSigner()).did, origin: ONION });
    expect(JSON.stringify(peers)).not.toContain(account.device.address.toLowerCase());
  });

  it('prefers devices whose share holds one of its groups (shares by group)', async () => {
    const { groupShare, shareIndex, SHARE_MOD } = require('../vendor/core/records/sealed');
    const group = 'tor-garden';
    await node._storage.put({ cid: 'bafkreimembershipfixture', data: { type: 'membership', id: `${group}|${account.accountId}`,
      communityId: group, accountId: account.accountId, status: 'joined', authorId: account.accountId }, timestamp: 1, publicKey: '0x', signature: '' } as any);
    const didWith = (want: boolean) => { for (let i = 0; ; i++) { const d = `did:ethr:0x${i.toString(16).padStart(40, '0')}`; if ((shareIndex(d) === groupShare(group)) === want) return d; } };
    const holder = { origin: `http://${'h'.replace('h', 'a').repeat(1)}${'b'.repeat(55)}.onion`, did: didWith(true), source: 'exchange' as const, lastSeen: Date.now() };
    const other = { origin: `http://${'c'.repeat(55)}d.onion`, did: didWith(false), source: 'exchange' as const, lastSeen: Date.now() };
    const found = await node._groupHoldersForTests([other, holder]);
    if (SHARE_MOD > 1) expect(found.map((p) => p.did)).toEqual([holder.did]);
  });

  it('Support the network: on by default (mobile data too); off, nobody can reach the phone and it stops listing itself', async () => {
    expect(await node.getNetworkSupport()).toEqual({ support: true, mobileData: true });
    mockEnsure.length = 0;
    await node.setNetworkSupport({ support: false });
    expect(mockEnsure.at(-1)).toBe(false);
    expect((await node.servePeers(true) as any[]).some((p) => p.origin === ONION)).toBe(false);
    await node.setNetworkSupport({ support: true });
    expect(mockEnsure.at(-1)).toBe(true);
    expect((await node.servePeers(true) as any[])[0]).toMatchObject({ origin: ONION });
  });

  it("shows a name changed on another of this account's devices", async () => {
    const { CryptoUtilsViem } = require('../vendor/hybrid/crypto');
    const { getUnlocked } = require('../node/account');
    const toSign = {
      data: { type: 'profile', id: account.accountId, did: account.accountId, name: 'Joey', chainSeq: 0,
        createdAt: new Date().toISOString(), authorId: account.accountId },
      publicKey: account.device.address, timestamp: Date.now(), vectorClock: {}, previousCid: undefined,
    };
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, account.device.privateKey);
    await node.receiveSyncPush([{ ...toSign, cid, signature }] as any, 'did:ethr:0x' + '9'.repeat(40));
    expect(getUnlocked()?.displayName).toBe('Joey');
  });

  it('group invites: a private link works once; the request arrives over the relay server; approval writes the invite', async () => {
    const { createCommunity } = require('../node/api/communities');
    const invites = require('../node/invites');
    const { decodeInviteLink } = require('../vendor/core/records/invite-link');
    const { handleRelayRequest } = jest.requireActual('../node/relay-server');
    const group = await createCommunity('Invite garden', '', { visibility: 'private' });
    const { link, public: isPublic } = await invites.createInviteLink(group.id);
    expect(isPublic).toBe(false);
    const decoded = decodeInviteLink(link);
    expect(decoded).toMatchObject({ c: group.id, p: false, o: ONION });
    const deps = { identity: () => null, authHeaders: async () => ({}), ingest: async () => 'stored',
      invites: (body: unknown) => invites.handleInviteRequest(body) } as any;
    const ask = async (accountId: string) => handleRelayRequest(ev('POST', '/api/invite/request', {
      ...(await signed('/api/invite/request')), body: JSON.stringify({ token: decoded.t, communityId: group.id, accountId, displayName: 'Bea' }),
    }), deps);
    const bea = 'did:demos:' + 'b'.repeat(64);
    expect((await ask(bea)).body).toEqual({ status: 'pending' });
    expect((await ask('did:demos:' + 'c'.repeat(64))).body).toEqual({ status: 'used' });
    // Unsigned requests are refused.
    expect((await handleRelayRequest(ev('POST', '/api/invite/request', { body: '{}' }), deps)).status).toBe(401);
    const huge = await handleRelayRequest(ev('POST', '/api/invite/request', {
      ...(await signed('/api/invite/request')), body: JSON.stringify({ pad: 'x'.repeat(4096) }),
    }), deps);
    expect(huge.status).toBe(413);
    const [req] = await invites.joinRequests(group.id);
    expect(req.request).toMatchObject({ accountId: bea, displayName: 'Bea', status: 'pending' });
    await invites.decideJoinRequest(req.token, true);
    expect((await ask(bea)).body).toEqual({ status: 'approved' });
    const invite = (await node._storage.query({ type: 'invite' } as never) as any[]).find((o) => o.data.id === `${group.id}|${bea}`);
    expect(invite?.data.status).toBe('active');
  });

  it('group invites: a public link carries no token and can be reused', async () => {
    const { createCommunity } = require('../node/api/communities');
    const invites = require('../node/invites');
    const { decodeInviteLink } = require('../vendor/core/records/invite-link');
    const group = await createCommunity('Open garden', '', { visibility: 'public' });
    const { link, public: isPublic } = await invites.createInviteLink(group.id);
    expect(isPublic).toBe(true);
    expect(decodeInviteLink(link)).toEqual({ c: group.id, n: 'Open garden', p: true, o: ONION });
  });

  it('publishes no record that links the account to its onion address', async () => {
    await node.synchronize();
    await node.synchronize();
    const all = await node._storage.query({} as never) as any[];
    expect(JSON.stringify(all)).not.toContain(ONION.replace('http://', ''));
  });
});

describe('response proof (ADR 084)', () => {
  it('signs its sync answer when the puller sends a challenge, so a desktop can verify who answered', async () => {
    const { verifySignedResponse } = require('../vendor/core/records/dht');
    const phonePriv = generatePrivateKey();
    const phoneDid = `did:ethr:${privateKeyToAccount(phonePriv).address.toLowerCase()}`;
    const page = { data: [], nextSeq: 3, headSeq: 3, storeId: 's' };
    const deps = { identity: () => ({ privateKey: phonePriv, did: phoneDid }), authHeaders: async () => ({}), ingest: async () => 'stored',
      sync: { page: async () => page, receive: async () => ({}), peers: async () => [] } } as any;
    _rateReset();
    const path = '/api/storage/sync?limit=500&afterSeq=0';
    const challenge = 'ab'.repeat(16);
    const r = await handleRelayRequest(ev('GET', path, { ...(await signed('/api/storage/sync')), challenge }), deps);
    expect(r.status).toBe(200);
    expect(r.text).toBe(JSON.stringify(page));
    const headers = { get: (k: string) => (r.headers as any)?.[k] ?? null };
    expect(await verifySignedResponse(phoneDid, `http://${HOST}${path}`, challenge, r.text!, headers)).toBe(true);
    expect(await verifySignedResponse(phoneDid, `http://${HOST}${path}`, challenge, '{"tampered":1}', headers)).toBe(false);
  });
});

describe('relay server over Tor (ADR 085)', () => {
  it('answers relay-key and proofs with the network key when reached through its onion address', async () => {
    const devicePriv = generatePrivateKey();
    const netPriv = generatePrivateKey();
    const netDid = `did:ethr:${privateKeyToAccount(netPriv).address.toLowerCase()}`;
    const deviceDid = `did:ethr:${privateKeyToAccount(devicePriv).address.toLowerCase()}`;
    const deps = { identity: () => ({ privateKey: devicePriv, did: deviceDid }), networkIdentity: async () => ({ privateKey: netPriv, did: netDid }),
      authHeaders: async () => ({}), ingest: async () => 'stored',
      sync: { page: async () => ({ data: [] }), receive: async () => ({}), peers: async () => [] } } as any;
    _rateReset();
    const key = await handleRelayRequest(ev('GET', '/api/relay/key'), deps);
    expect((key.body as any).did).toBe(netDid);
    const lan = await handleRelayRequest({ ...ev('GET', '/api/relay/key'), host: '192.168.0.30:43183' }, deps);
    expect((lan.body as any).did).toBe(deviceDid);
    const path = '/api/storage/sync?afterSeq=0';
    const proof = await handleRelayRequest(ev('GET', path, { ...(await signed('/api/storage/sync')), challenge: 'cd'.repeat(16) }), deps);
    expect((proof.headers as any)['x-demos-response-did']).toBe(netDid);
  });
});

describe('Tor errors in plain words', () => {
  it('turns native Tor failures into readable messages', () => {
    const { torErrorMessage } = jest.requireActual('../node/tor');
    expect(torErrorMessage(new Error("Call to function 'DemosBackgroundSync.torFetch' has been rejected. Caused by: java.net.SocketException: SOCKS: Host unreachable")))
      .toMatch(/can.t be reached right now/);
    expect(torErrorMessage(new Error('Tor is still connecting (40%)'))).toMatch(/still connecting/);
    expect(torErrorMessage(new Error('weird'))).toBe('Could not reach that device through Tor.');
  });
});
