/** Shamir secret sharing over the secp256k1 group order n (ADR 037):
 * the voter's random ballot key is split t-of-n to drawn panel members.
 */
import { secp256k1 } from '@noble/curves/secp256k1';
import { hexToBytes, randomBytes } from '@noble/hashes/utils';

const ZERO = BigInt(0), ONE = BigInt(1), TWO = BigInt(2), EIGHT = BigInt(8), FF = BigInt(0xff);

const n = secp256k1.CURVE.n;

function bytesToBig(b: Uint8Array): bigint {
  let r = ZERO;
  for (const byte of b) r = (r << EIGHT) | BigInt(byte);
  return r;
}

function bigToBytes(x: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = x;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & FF);
    v >>= EIGHT;
  }
  return out;
}

const mod = (x: bigint) => ((x % n) + n) % n;

function modPow(base: bigint, exp: bigint): bigint {
  let r = ONE;
  let b = mod(base);
  let e = exp;
  while (e > ZERO) {
    if (e & ONE) r = mod(r * b);
    b = mod(b * b);
    e >>= ONE;
  }
  return r;
}

const modInv = (x: bigint) => modPow(mod(x), n - TWO); // n is prime

export function randomSecret(): Uint8Array {
  for (;;) {
    const s = bytesToBig(randomBytes(32));
    if (s > ZERO && s < n) return bigToBytes(s);
  }
}

/** y values are 64-char hex scalars mod n; x runs 1..n. */
export function split(secret: Uint8Array, t: number, k: number): { x: number; y: string }[] {
  const s = bytesToBig(secret);
  if (s >= n) throw new Error('split: secret out of range');
  if (t < 1 || t > k) throw new Error('split: invalid threshold');
  const coeffs: bigint[] = [s];
  for (let i = 1; i < t; i++) coeffs.push(mod(bytesToBig(randomBytes(32))));
  const shares: { x: number; y: string }[] = [];
  for (let x = 1; x <= k; x++) {
    const xi = BigInt(x);
    let y = ZERO;
    for (let i = coeffs.length - 1; i >= 0; i--) y = mod(y * xi + coeffs[i]);
    shares.push({ x, y: bigToBytes(y).reduce((h, b) => h + b.toString(16).padStart(2, '0'), '') });
  }
  return shares;
}

const SHARE_Y = /^[0-9a-f]{64}$/;

export function combine(shares: { x: number; y: string }[]): Uint8Array {
  if (shares.length === 0) throw new Error('combine: no shares');
  const xs = new Set<number>();
  let secret = ZERO;
  for (const { x: xi, y: yi } of shares) {
    if (!Number.isInteger(xi) || xi < 1 || xi > 255) throw new Error('combine: bad x');
    if (xs.has(xi)) throw new Error('combine: duplicate x');
    xs.add(xi);
    if (!SHARE_Y.test(yi)) throw new Error('combine: bad y');
    const yBig = bytesToBig(hexToBytes(yi));
    if (yBig >= n) throw new Error('combine: y out of range');
    const xI = BigInt(xi);
    const yI = yBig;
    let num = ONE;
    let den = ONE;
    for (const { x: xj } of shares) {
      if (xj === xi) continue;
      const xJ = BigInt(xj);
      num = mod(num * (ZERO - xJ));
      den = mod(den * (xI - xJ));
    }
    secret = mod(secret + yI * num * modInv(den));
  }
  return bigToBytes(secret);
}

