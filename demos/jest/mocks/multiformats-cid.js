// Deterministic stand-in for ESM-only multiformats/cid — jest's CJS
// resolver cannot load the real package. cid = 'bafk-' + sha256(json),
// consistent across create+verify in tests.
module.exports.CID = {
  create: (_v, _c, h) => ({ toString: () => `bafk-${h.hex}` }),
};
