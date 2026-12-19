const crypto = require('crypto');
module.exports.sha256 = {
  digest: async (bytes) => ({
    hex: crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex'),
  }),
};
