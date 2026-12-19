/** @jest-environment node */
// A pushed copy that lost a raced same-id root is told so ('id-exists'),
// so the pusher drops it instead of re-sending it forever (owner's PC,
// 2026-12-19: one losing log-checkpoint re-pushed and logged 634 times).
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { POST } from './route';
import hybridStorage from '@/lib/hybrid-storage';
import { PEER_AUTH_MESSAGE } from '@/lib/peer-auth';
import { CryptoUtilsViem } from '../../../../lib/hybrid/crypto';
import { mkTestAccount } from '../../../test-utils/accounts';

const sign = async (acct: any, data: Record<string, unknown>, ts: number) => {
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address, timestamp: ts, vectorClock: {}, previousCid: undefined,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign as any);
  const signature = await CryptoUtilsViem.signData({ ...toSign, cid } as any, acct.device.privateKey);
  return { ...toSign, cid, signature } as any;
};

it("answers 'id-exists' for a pushed raced copy that lost, and logs it once", async () => {
  process.env.DEMOS_OPEN_PEER_SYNC = '1';
  const a = await mkTestAccount('raced-push');
  const x = await sign(a, { type: 'profile', id: a.accountId, name: 'A' }, Date.now());
  const y = await sign(a, { type: 'profile', id: a.accountId, name: 'A on the phone' }, Date.now() + 1);
  const [winner, loser] = x.cid < y.cid ? [x, y] : [y, x];
  expect(await hybridStorage.ingest(winner)).toBe('stored');

  const key = generatePrivateKey();
  const peer = privateKeyToAccount(key);
  const did = `did:ethr:${peer.address.toLowerCase()}`;
  const push = async () => {
    const url = 'https://n.test/api/storage/sync';
    const ts = Date.now();
    const headers = {
      'content-type': 'application/json', 'x-demos-node-did': did, 'x-demos-node-timestamp': String(ts),
      'x-demos-node-signature': await peer.signMessage({ message: PEER_AUTH_MESSAGE(did, ts, url) }),
    };
    return (await POST(new Request(url, { method: 'POST', headers, body: JSON.stringify({ objects: [loser] }) }) as any)).json();
  };
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const first = await push();
    expect(first.rejected).toEqual([loser.cid]);
    expect(first.rejectedReasons[loser.cid]).toBe('id-exists');
    await push();
    await push();
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('Engine rejected object') && c.includes(loser.cid))).toHaveLength(1);
  } finally {
    warn.mockRestore();
    delete process.env.DEMOS_OPEN_PEER_SYNC;
  }
});
