import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import * as SecureStore from 'expo-secure-store';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { getUnlocked, loadSigchain } from '../node/account';
import {
  checkPairedPresence, createPairedPresenceRequest, forgetPairedPresence, savePairedPresence,
} from '../node/paired-presence';
import {
  makePresenceCode, makePresenceReply, presenceContext, presenceOfferMessage, readPresenceRequest,
} from '../vendor/core/records/paired-presence';
import { wrapContentKey } from '../vendor/core/records/sealed';

jest.mock('../node/account', () => ({ getUnlocked: jest.fn(), loadSigchain: jest.fn() }));
jest.mock('expo-modules-core', () => {
  const native = { checkPairedPresence: jest.fn() };
  return { requireOptionalNativeModule: () => native };
});
jest.mock('expo-secure-store', () => {
  let value: string | null = null;
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: async () => value,
    setItemAsync: jest.fn(async (_key, data) => { value = data; }),
    deleteItemAsync: async () => { value = null; },
  };
});

const native = requireOptionalNativeModule<{ checkPairedPresence: jest.Mock }>('DemosBackgroundSync')!;
const phoneKey = generatePrivateKey();
const pc = privateKeyToAccount(generatePrivateKey());
const phoneAccount = privateKeyToAccount(phoneKey);
const phone = phoneAccount.address.toLowerCase();
const desktop = pc.address.toLowerCase();
const accountId = 'did:demos:synthetic';
const unlocked = { accountId, device: { privateKey: phoneKey, address: phone, did: `did:ethr:${phone}` }, displayName: 'Fixture' };
const key = 'ab'.repeat(32);
const chain = () => ({ devices: {
  [phone]: { entry: { platform: 'android' } },
  [desktop]: { entry: { platform: 'windows' } },
} }) as Awaited<ReturnType<typeof loadSigchain>>;

async function codes() {
  const request = readPresenceRequest(await createPairedPresenceRequest())!;
  const offer = { accountId, desktop, phone, hosts: ['192.168.5.2'], expires: request.expires };
  const { ephPub, wrapNonce, wrappedKey } = wrapContentKey(presenceContext(offer), phoneAccount.publicKey, key);
  const wrap = { ephPub, wrapNonce, wrappedKey };
  const signature = await pc.signMessage({ message: presenceOfferMessage({ ...offer, wrap }) });
  const code = { ...offer, wrap, signature };
  return {
    good: makePresenceCode(code),
    tampered: makePresenceCode({ ...code, hosts: ['192.168.5.3'] }),
    expired: makePresenceCode({ ...code, expires: Date.now() - 1 }),
  };
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(getUnlocked).mockReturnValue(unlocked);
  jest.mocked(loadSigchain).mockImplementation(async () => chain());
  await forgetPairedPresence();
});

it('uses only a valid installed pairing and sends a presence probe, not a sync request', async () => {
  expect(await checkPairedPresence()).toBe(false);
  expect(native.checkPairedPresence).not.toHaveBeenCalled();
  const { good, tampered, expired } = await codes();
  await expect(savePairedPresence(tampered)).rejects.toThrow('invalid-pairing');
  await expect(savePairedPresence(expired)).rejects.toThrow('invalid-pairing');
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  await savePairedPresence(good);
  native.checkPairedPresence.mockImplementation(async (host: string, message: string) => {
    const probe = JSON.parse(message);
    expect(host).toBe('192.168.5.2');
    expect(Object.keys(probe).sort()).toEqual(['kind', 'mac', 'nonce', 'ts']);
    return JSON.stringify(makePresenceReply(key, probe));
  });
  expect(await checkPairedPresence()).toBe(true);
  await forgetPairedPresence();
  expect(await checkPairedPresence()).toBe(false);
  expect(native.checkPairedPresence).toHaveBeenCalledTimes(1);
});

it('never probes when the phone is locked or the linked PC has been revoked', async () => {
  await savePairedPresence((await codes()).good);
  jest.mocked(getUnlocked).mockReturnValue(null);
  expect(await checkPairedPresence()).toBe(false);
  await expect(createPairedPresenceRequest()).rejects.toThrow('unavailable');
  jest.mocked(getUnlocked).mockReturnValue(unlocked);
  const revoked = chain();
  revoked.devices[desktop].revokedAtSeq = 2;
  jest.mocked(loadSigchain).mockResolvedValue(revoked);
  expect(await checkPairedPresence()).toBe(false);
  expect(native.checkPairedPresence).not.toHaveBeenCalled();
});
