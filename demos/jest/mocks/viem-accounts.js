// viem/accounts stand-in for jest — deterministic keys/accounts whose
// signMessage produces the mock-viem signature format.
const crypto = require('crypto');
const sha = (m) => crypto.createHash('sha256').update(m).digest('hex');

module.exports = {
  generatePrivateKey: () => `0x${'ab'.repeat(32)}`,
  privateKeyToAccount: (pk) => {
    const address = `0x${pk.slice(-40).padStart(40, '0')}`;
    return {
      address,
      signMessage: async ({ message }) => `0xsig:${sha(message)}:${address}`,
    };
  },
};
