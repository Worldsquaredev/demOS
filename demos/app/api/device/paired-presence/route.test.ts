/** @jest-environment node */
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { getServerSession } from 'next-auth/next';
import { getUnlocked, loadSigchain } from '../../../lib/device/keystore';
import { respondToPairedPresence } from '../../../lib/device/paired-presence';
import {
  makePresenceProbe, presenceContext, presencePhoneMessage, readPresenceCode, verifyPresenceReply,
} from '../../../../lib/core/records/paired-presence';
import { unwrapContentKey } from '../../../../lib/core/records/sealed';
import { DELETE, GET, POST } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('../../../lib/device/keystore', () => ({ getUnlocked: jest.fn(), loadSigchain: jest.fn() }));
jest.mock('../../../lib/device/dpapi', () => ({
  dpapiProtect: async (data: string) => `protected:${data}`,
  dpapiUnprotect: async (blob: string) => blob.slice('protected:'.length),
}));
jest.mock('../../../lib/auth', () => ({ authOptions: {} }));
jest.mock('../../../lib/network/paired-presence', () => ({
  ...jest.requireActual('../../../lib/network/paired-presence'),
  localPrivateAddresses: () => [{ address: '192.168.12.3' }],
  supportsPairedPresence: () => true,
}));

const phoneKey = generatePrivateKey();
const pcKey = generatePrivateKey();
const stranger = privateKeyToAccount(generatePrivateKey());
const phoneAccount = privateKeyToAccount(phoneKey);
const phone = phoneAccount.address.toLowerCase();
const desktop = privateKeyToAccount(pcKey).address.toLowerCase();
const accountId = 'did:demos:synthetic';
const unlocked = { accountId, device: { privateKey: pcKey, address: desktop, did: `did:ethr:${desktop}` }, displayName: 'Fixture' };
const chain = () => ({ devices: {
  [phone]: { entry: { platform: 'android' } },
  [desktop]: { entry: { platform: 'windows' } },
} }) as Awaited<ReturnType<typeof loadSigchain>>;
const req = (method: string, body?: unknown, lan = false) => new Request('http://127.0.0.1/api/device/paired-presence', {
  method,
  headers: { 'content-type': 'application/json', ...(lan && { 'x-demos-lan': '1' }) },
  body: body ? JSON.stringify(body) : undefined,
});

beforeEach(async () => {
  jest.mocked(getUnlocked).mockReturnValue(unlocked);
  jest.mocked(loadSigchain).mockImplementation(async () => chain());
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: accountId } });
  await DELETE(req('DELETE'));
});

afterEach(async () => {
  jest.mocked(getUnlocked).mockReturnValue(unlocked);
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: accountId } });
  await DELETE(req('DELETE'));
});

it('keeps management local, authenticated, and unlocked', async () => {
  expect((await POST(req('POST', {}, true))).status).toBe(404);
  expect(await (await GET(req('GET'))).json()).toEqual({ phone: null });
  jest.mocked(getServerSession).mockResolvedValue(null);
  expect((await GET(req('GET'))).status).toBe(401);
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: accountId } });
  jest.mocked(getUnlocked).mockReturnValue(null);
  expect((await DELETE(req('DELETE'))).status).toBe(423);
});

it('encrypts the presence key for the selected linked phone and stops on revocation or opt-out', async () => {
  const expires = Date.now() + 60_000;
  const message = presencePhoneMessage(accountId, phone, expires);
  const bad = await stranger.signMessage({ message });
  expect((await POST(req('POST', { phone, request: `${expires}.${bad}` }))).status).toBe(400);
  const sig = await phoneAccount.signMessage({ message });
  const res = await POST(req('POST', { phone, request: `${expires}.${sig}` }));
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const { code } = await res.json();
  const offer = readPresenceCode(code)!;
  const context = presenceContext(offer);
  const wrap = { ...offer.wrap, accountId: context };
  expect(unwrapContentKey(pcKey, context, wrap)).toBeNull();
  const key = unwrapContentKey(phoneKey, context, wrap)!;
  expect(key).toMatch(/^[a-f0-9]{64}$/);
  expect(code).not.toContain(key);
  const probe = makePresenceProbe(key);
  expect(await respondToPairedPresence(probe)).toBeNull();
  jest.mocked(getUnlocked).mockReturnValue(null);
  expect(verifyPresenceReply(key, probe, await respondToPairedPresence(probe))).toBe(true);
  const revoked = chain();
  revoked.devices[phone].revokedAtSeq = 5;
  jest.mocked(loadSigchain).mockResolvedValue(revoked);
  expect(await respondToPairedPresence(makePresenceProbe(key))).toBeNull();
  jest.mocked(loadSigchain).mockResolvedValue(chain());
  jest.mocked(getUnlocked).mockReturnValue(unlocked);
  expect((await DELETE(req('DELETE'))).status).toBe(200);
  jest.mocked(getUnlocked).mockReturnValue(null);
  expect(await respondToPairedPresence(makePresenceProbe(key))).toBeNull();
});
