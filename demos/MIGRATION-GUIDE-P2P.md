# P2P Service Migration Guide

This guide explains how to migrate from the old P2P service implementations to the standardized CoreP2PService implementation.

## Key Changes

1. **Standardized CoreP2PService**
   - Comprehensive feature set with robust error handling
   - Better message delivery guarantees
   - Improved connection management
   - Modular design with better documentation

2. **Updated Dependencies**
   - Updated to latest libp2p and related packages
   - Added proper type definitions

## Migration Steps

### 1. Update Dependencies

Update your `package.json` with these dependencies:

```json
{
  "dependencies": {
    "@chainsafe/libp2p-gossipsub": "^7.0.0",
    "@chainsafe/libp2p-noise": "^9.0.0",
    "@libp2p/bootstrap": "^3.0.0",
    "@libp2p/kad-dht": "^9.0.0",
    "@libp2p/mdns": "^10.0.0",
    "@libp2p/mplex": "^9.0.0",
    "@libp2p/peer-id-factory": "^3.0.0",
    "@libp2p/peer-store": "^10.0.0",
    "@libp2p/peer-discovery": "^10.0.0",
    "@libp2p/websockets": "^9.0.0",
    "libp2p": "^0.42.0",
    "pino": "^8.0.0",
    "pino-pretty": "^10.0.0"
  },
  "devDependencies": {
    "@types/node": "^18.0.0",
    "@types/pino": "^8.0.0",
    "@types/pino-pretty": "^8.0.0",
    "typescript": "^5.0.0"
  }
}
```

### 2. Update Imports

Replace old imports with new ones:

```typescript
// Old
import { P2PService } from './lib/p2p/P2PService';
// or
import { P2PService } from './lib/p2p/P2PService.fixed';
// or
import { SimpleP2PService } from './lib/hybrid/p2p/SimpleP2PService';

// New - standardized implementation
import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';
```

### 3. Update P2P Service Initialization

```typescript
// Old - P2PService or SimpleP2PService
const p2pService = new P2PService({
  // old options
});
// or
const p2pService = P2PService.getInstance({
  // old options
});

// New - CoreP2PService
const p2pService = new CoreP2PService({
  // New options with types
  peerId: existingPeerId, // optional
  listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
  bootstrapPeers: [
    '/dnsaddr/bootstrap.libp2p.io/p2p/QmNnooDu7bfjPFoTZYxMNLWUQJyrVwtbZg5gBMjTezGAJN',
    '/dnsaddr/bootstrap.libp2p.io/p2p/QmQCU2EcMqAqQPR2i9bChDtGNJchTbq5TbXJJ16u19uLTa'
  ],
  enableDHT: true,
  enablePubSub: true,
  enableWebRTC: true,
  enableNAT: true,
  enableRelay: true,
  peerStorePath: './data/peers.json',
  maxConnections: 100,
  minConnections: 10
});

// Start the service
await p2pService.init();
await p2pService.start();
```

### 4. Peer Management

```typescript
// Peer management is now handled internally by CoreP2PService
// You can access peer information through CoreP2PService methods

// Get connected peers
const peers = p2pService.getConnectedPeers();

// Get peer info
const peerInfo = p2pService.getPeerInfo();

// Connect to a peer
await p2pService.connect(multiaddr);
  maxPeers: 100,
  minPeers: 10,
  peerStorePath: './data/peers.json',
  maxPeerScore: 1000,
  minPeerScore: -1000,
  scoreDecay: 0.95,
  pruneInterval: 30000,
  backoffTime: 60000,
  maxConnectionAttempts: 5
});

// Start the peer manager
await peerManager.start();

// Later, when shutting down
await peerManager.stop();
```

### 5. Update Subscription and Publishing

```typescript
// Old subscription
await p2pService.subscribe(topic, (data) => {
  console.log('Message received:', data);
});

// New subscription with CoreP2PService - includes sender and topic information
await p2pService.subscribe(topic, (data, from, topic) => {
  console.log(`Message from ${from} on ${topic}:`, data);
}, { includeFrom: true, includeTopic: true });

// Publishing works the same way
await p2pService.publish(topic, new TextEncoder().encode(message));
```

## Breaking Changes

1. **Type Safety**
   - All methods now have proper TypeScript types
   - Method signatures have changed for better type safety

2. **Error Handling**
   - More consistent error handling with async/await
   - Better error messages and logging

3. **Configuration**
   - Updated configuration options with better defaults
   - More consistent naming

4. **Subscription Callbacks**
   - Callbacks now receive additional parameters (from, topic)
   - Need to specify options to receive these parameters

## Testing

1. Start the P2P service and verify it connects to bootstrap nodes
2. Test peer discovery and connection management
3. Verify persistence of peer information
4. Test error conditions and recovery

## Troubleshooting

If you encounter issues:

1. Check the logs for error messages
2. Verify your configuration
3. Ensure all dependencies are up to date
4. Check network connectivity

## Rollback Plan

If you need to rollback:

1. Revert to the previous version of the code
2. Restore from backup if needed
3. Verify all functionality is working as expected
