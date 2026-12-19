# DEMOS P2P Service

This directory contains the P2P networking components for the DEMOS application, providing decentralized communication between nodes in the network.

> **NOTE:** The project has standardized on using `CoreP2PService` as the primary P2P implementation. Other implementations (`P2PService`, `P2PService.fixed`, `SimpleP2PService`) are deprecated and will be removed in future versions.

## Features

- **Peer Discovery**: Automatic discovery of peers using DHT and mDNS
- **Secure Communication**: End-to-end encryption using Noise protocol
- **Pub/Sub Messaging**: Publish-subscribe messaging for real-time updates
- **Peer Scoring**: Adaptive peer scoring to maintain network health
- **Persistence**: Save and load peer information between sessions
- **NAT Traversal**: Automatic NAT hole punching for direct connections
- **Relay Support**: Optional relay for NAT traversal fallback
- **Encrypted Communication**: All communication is encrypted using Noise protocol
- **TypeScript Support**: Fully typed API for better developer experience

## Architecture

The P2P layer is built on top of libp2p and uses the following components:

- **Transports**: WebSockets (browser and Node.js)
- **Stream Muxing**: mplex
- **Encryption**: Noise protocol
- **Peer Discovery**: Bootstrap nodes and PubSub peer discovery
- **PubSub**: GossipSub for efficient message propagation

## Usage

### Initialization

```typescript
import { CoreP2PService } from '../hybrid/p2p/CoreP2PService'

// Create a new P2P service instance
const p2pService = new CoreP2PService({
  listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
  bootstrapPeers: []
})

// Start the service
await p2pService.start()
```

### Publishing Messages

```typescript
// Publish a message to a topic
const topic = 'proposals'
const message = new TextEncoder().encode('Hello, P2P!')
await p2pService.publish(topic, message)
```

### Subscribing to Topics

```typescript
// Subscribe to a topic
await p2pService.subscribe('proposals', (data, from, topic) => {
  const message = new TextDecoder().decode(data)
  console.log(`Received message from ${from} on ${topic}:`, message)
}, { includeFrom: true, includeTopic: true })
```

### Connecting to Peers

```typescript
// Connect to a specific peer
const multiaddr = '/ip4/1.2.3.4/tcp/12345/ws/p2p/QmPeerId'
await p2pService.connect(multiaddr)

// List connected peers
const peers = p2pService.getConnectedPeers()
console.log('Connected peers:', peers)

// Get peer info
const peerInfo = p2pService.getPeerInfo()
console.log('Peer info:', peerInfo)
```

## Testing

Run the tests with:

```bash
npm run test:p2p
```

## CLI Tool

A simple CLI tool is provided for testing the P2P functionality:

```bash
npm run p2p:cli
```

Available commands:
- `help` - Show help message
- `peers` - List connected peers
- `connect <multiaddr>` - Connect to a peer
- `subscribe <topic>` - Subscribe to a topic
- `publish <topic> <message>` - Publish a message to a topic
- `exit` - Exit the CLI

## Configuration

The CoreP2PService can be configured with the following options:

- `peerId`: Optional PeerId instance (auto-generated if not provided)
- `listenAddresses`: Array of multiaddrs to listen on
- `bootstrapPeers`: Array of bootstrap peer multiaddrs
- `enableDHT`: Enable DHT for peer and content discovery (default: false)
- `enableMDNS`: Enable multicast DNS for local peer discovery (default: true)
- `debug`: Enable debug logging (default: false)
- `timeout`: Connection timeout in milliseconds (default: 10000)

## Security Considerations

- All communication is encrypted using the Noise protocol
- Messages are signed by the sender
- Peer discovery is limited to configured bootstrap nodes and known peers
- Consider rate limiting and message validation in production

## License

MIT
