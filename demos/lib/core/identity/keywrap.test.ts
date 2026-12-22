/** @jest-environment node */
import { checkPin, KeywrapError, unwrapSecret, wrapSecret } from './keywrap';
import { generatePrivateKey } from 'viem/accounts';

const FAST = { N: 2 ** 10 };

describe('keywrap', () => {
  it('checkPin enforces min 6 chars', () => {
    expect(checkPin('12345')).toBe(false);
    expect(checkPin('123456')).toBe(true);
  });

  it('wrap/unwrap round-trips a hex secret', async () => {
    const secret = generatePrivateKey();
    const wrapped = await wrapSecret(secret, 'correct horse', FAST);
    const doc = JSON.parse(wrapped);
    expect(doc.format).toBe('demos-keywrap');
    expect(doc.v).toBe(1);
    expect(doc.kdf.name).toBe('scrypt');
    expect(doc.cipher.name).toBe('xchacha20poly1305');
    expect(await unwrapSecret(wrapped, 'correct horse')).toBe(secret.slice(2).toLowerCase());
  });

  it('wrong pin throws wrong-pin', async () => {
    const wrapped = await wrapSecret(generatePrivateKey(), 'pin-123', FAST);
    await expect(unwrapSecret(wrapped, 'pin-124')).rejects.toThrow('wrong-pin');
    await expect(unwrapSecret(wrapped, 'pin-124')).rejects.toBeInstanceOf(KeywrapError);
  });

  it('corrupt input throws corrupt', async () => {
    await expect(unwrapSecret('not json', 'pin-123')).rejects.toThrow('corrupt');
    await expect(unwrapSecret('{"v":1}', 'pin-123')).rejects.toThrow('corrupt');
  });

  it('unknown version throws unsupported', async () => {
    const wrapped = await wrapSecret(generatePrivateKey(), 'pin-123', FAST);
    const doc = JSON.parse(wrapped);
    doc.v = 2;
    await expect(unwrapSecret(JSON.stringify(doc), 'pin-123')).rejects.toThrow('unsupported');
  });

  it('rejects hostile kdf params as corrupt without doing the work', async () => {
    const wrapped = await wrapSecret(generatePrivateKey(), 'pin-123', FAST);
    const doc = JSON.parse(wrapped);
    for (const bad of [2 ** 30, 2 ** 21, 2 ** 9, 3, 0, -1, 'x']) {
      const tampered = { ...doc, kdf: { ...doc.kdf, N: bad } };
      await expect(unwrapSecret(JSON.stringify(tampered), 'pin-123')).rejects.toThrow('corrupt');
    }
    const badSalt = { ...doc, kdf: { ...doc.kdf, salt: 'zz'.repeat(16) } };
    await expect(unwrapSecret(JSON.stringify(badSalt), 'pin-123')).rejects.toThrow('corrupt');
    const shortSalt = { ...doc, kdf: { ...doc.kdf, salt: 'aa' } };
    await expect(unwrapSecret(JSON.stringify(shortSalt), 'pin-123')).rejects.toThrow('corrupt');
    const badNonce = { ...doc, cipher: { ...doc.cipher, nonce: 'aa'.repeat(12) } };
    await expect(unwrapSecret(JSON.stringify(badNonce), 'pin-123')).rejects.toThrow('corrupt');
    const badCt = { ...doc, ciphertext: 'not-hex!' };
    await expect(unwrapSecret(JSON.stringify(badCt), 'pin-123')).rejects.toThrow('corrupt');
  });

  it('tampered header fails authentication', async () => {
    const wrapped = await wrapSecret(generatePrivateKey(), 'pin-123', FAST);
    const doc = JSON.parse(wrapped);
    // A different first byte (a fixed 'ff' was a no-op one time in 256).
    doc.kdf.salt = (doc.kdf.salt.startsWith('ff') ? '00' : 'ff') + doc.kdf.salt.slice(2);
    await expect(unwrapSecret(JSON.stringify(doc), 'pin-123')).rejects.toThrow();
  });
});
