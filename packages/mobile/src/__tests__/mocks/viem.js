// Jest shim for `import ... from 'viem'`. The vendored code only needs
// EIP-191 signature helpers; viem 1.x loads @noble/curves via a lazy
// dynamic import that jest's CJS environment cannot run, so they are
// re-implemented here directly on noble.
import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { utf8ToBytes, hexToBytes, bytesToHex } from '@noble/hashes/utils';

const PREFIX = '\x19Ethereum Signed Message:\n';

// Accepts both call shapes the vendored code uses:
//   hashMessage('raw-string')            (vendor/core/records/sealed.ts)
//   hashMessage({ message })             (viem-style callers)
export function hashMessage(arg) {
  const message = typeof arg === 'object' && arg !== null ? arg.message : arg;
  // viem prefixes the UTF-8 BYTE length, not the UTF-16 .length — a
  // non-ASCII message otherwise hashes differently than signMessage.
  return keccak_256(utf8ToBytes(`${PREFIX}${utf8ToBytes(message).length}${message}`));
}

function recover(signature, digest) {
  const raw = hexToBytes(signature.replace(/^0x/, ''));
  const v = raw[64];
  const recid = v >= 27 ? v - 27 : v;
  return secp256k1.Signature.fromCompact(raw.slice(0, 64))
    .addRecoveryBit(recid)
    .recoverPublicKey(digest);
}

// Recover over a raw 32-byte digest ({hash}) — or, for older callers,
// an EIP-191 message ({message}).
export async function recoverPublicKey({ hash, message, signature }) {
  const digest = hash !== undefined
    ? (typeof hash === 'string' ? hexToBytes(hash.replace(/^0x/, '')) : hash)
    : hashMessage({ message });
  const pub = recover(signature, digest);
  return `0x${bytesToHex(pub.toRawBytes(false))}`;
}

export const keccak256 = (value) =>
  `0x${bytesToHex(keccak_256(typeof value === 'string' && value.startsWith('0x') ? hexToBytes(value.slice(2)) : utf8ToBytes(String(value))))}`;
export const stringToHex = (value) => `0x${bytesToHex(utf8ToBytes(value))}`;
export const hexToString = (hex) => new TextDecoder().decode(hexToBytes(String(hex).replace(/^0x/, '')));

export async function recoverMessageAddress({ message, signature }) {
  const pub = recover(signature, hashMessage({ message }));
  const raw = pub.toRawBytes(false);
  return `0x${bytesToHex(keccak_256(raw.slice(1)).slice(-20))}`;
}
