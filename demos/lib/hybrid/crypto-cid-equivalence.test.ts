/** @jest-environment node */
// crypto.ts generates CIDs with @noble/hashes sha256 + a manually built
// multihash digest (Hermes lacks WebCrypto). This proves the result is
// byte-identical to the previous multiformats/hashes/sha2 implementation.
import { CID } from 'multiformats/cid';
import { sha256 as mfSha256 } from 'multiformats/hashes/sha2';
import * as json from 'multiformats/codecs/json';
import { CryptoUtilsViem } from './crypto';

describe('generateCID noble/sha2 equivalence', () => {
  it('produces the same CID as multiformats/hashes/sha2 for a fixed object', async () => {
    const data = {
      data: { type: 'probe', id: 'fixed', n: 42 },
      publicKey: '0x0000000000000000000000000000000000000001',
      timestamp: 1735689600000,
      vectorClock: {},
      previousCid: undefined,
    };
    const viaCryptoUtils = await CryptoUtilsViem.generateCID(data);
    const hash = await mfSha256.digest(json.encode(data));
    const viaMultiformats = CID.create(1, 0x55, hash).toString();
    expect(viaCryptoUtils).toBe(viaMultiformats);
  });
});
