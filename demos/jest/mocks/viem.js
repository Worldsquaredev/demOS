// Faithful stand-in for viem in jest — viem resolves to untranspiled ESM
// sources in this tree. Signatures embed sha256(message) + signer address
// so recovery behaves like real ECDSA recovery for test purposes.
const crypto = require('crypto');
const sha = (m) => crypto.createHash('sha256').update(m).digest('hex');

module.exports = {
  recoverMessageAddress: async ({ message, signature }) => {
    const m = /^0x(?:sig|peer):([0-9a-f]{64}):(0x[0-9a-fA-F]{40})$/.exec(signature);
    if (!m) throw new Error('invalid signature');
    if (m[1] !== sha(message)) throw new Error('signature does not match message');
    return m[2];
  },
};
