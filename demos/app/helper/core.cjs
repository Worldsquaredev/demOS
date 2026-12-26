const keystore = require('../lib/device/keystore.ts');
const { networkSigner } = require('../lib/network/network-key.ts');

function loadCore() {
  return require('../lib/hybrid-storage.ts').default;
}

function loadHandlers() {
  return {
    '/api/storage/sync': require('../api/storage/sync/route.ts'),
    '/api/storage/peers': require('../api/storage/peers/route.ts'),
    '/api/storage/dht': require('../api/storage/dht/route.ts'),
    '/api/rendezvous': require('../api/rendezvous/route.ts'),
    '/api/relay/key': require('../api/relay/key/route.ts'),
    '/api/relay/onion': require('../api/relay/onion/route.ts'),
  };
}

module.exports = { keystore, networkSigner, loadCore, loadHandlers };
