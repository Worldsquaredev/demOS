import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { DeviceKey } from './types';

const PRIVATE_KEY_RE = /^0x[0-9a-fA-F]{64}$/;

export function generateDeviceKey(): DeviceKey {
  return deviceKeyFromPrivate(generatePrivateKey());
}

export function deviceKeyFromPrivate(privateKey: string): DeviceKey {
  if (!PRIVATE_KEY_RE.test(privateKey)) {
    throw new Error('invalid private key: expected 0x-prefixed 32-byte hex');
  }
  const account = privateKeyToAccount(privateKey as `0x${string}`);
  const address = account.address.toLowerCase();
  return {
    privateKey: privateKey as `0x${string}`,
    address,
    did: `did:ethr:${address}`,
  };
}
