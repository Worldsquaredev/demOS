import { createLibp2p } from 'libp2p';
import { webSockets } from '@libp2p/websockets';
import { noise } from '@chainsafe/libp2p-noise';
import { mplex } from '@libp2p/mplex';
import { kadDHT } from '@libp2p/kad-dht';
import { multiaddr } from '@multiformats/multiaddr';
import { peerIdFromString } from '@libp2p/peer-id';
import { createFromJSON } from '@libp2p/peer-id-factory';
import { createEd25519PeerId } from '@libp2p/peer-id-factory';
import { peerIdFromString as peerIdFromStringFunction } from '@libp2p/peer-id';
import { PeerId } from '@libp2p/interface/peer-id';
import { CustomEvent, EventEmitter } from '@libp2p/interfaces/events';

// Configuration
const BOOTSTRAP_PORT = 4001;
const BOOTSTRAP_WS_PORT = 4002;
const BOOTSTRAP_KEY = process.env.BOOTSTRAP_KEY; // For persistent identity

class BootstrapNode extends EventEmitter {
  private node: any;
  private peerId: PeerId | null = null;
  private peers = new Set<string>();
  private isRunning = false;

  constructor() {
    super();
  }

  async start() {
    if (this.isRunning) return;
    
    try {
      // Create or load peer ID
      this.peerId = await this.getOrCreatePeerId();
      
      // Create libp2p node
      this.node = await createLibp2p({
        peerId: this.peerId,
        addresses: {
          listen: [
            `/ip4/0.0.0.0/tcp/${BOOTSTRAP_PORT}`,
            `/ip4/0.0.0.0/tcp/${BOOTSTRAP_WS_PORT}/ws`
          ]
        },
        transports: [webSockets()],
        connectionEncryption: [noise()],
        streamMuxers: [mplex()],
        dht: kadDHT({
          clientMode: false // Bootstrap nodes are servers
        })
      });

      // Set up event handlers
      this.setupEventHandlers();

      // Start the node
      await this.node.start();
      this.isRunning = true;

      // Log our addresses
      const addresses = this.node.getMultiaddrs().map(addr => addr.toString());
      console.log('🚀 Bootstrap node started!');
      console.log('Peer ID:', this.node.peerId.toString());
      console.log('Listening on:');
      addresses.forEach(addr => console.log(`  ${addr}/p2p/${this.node.peerId.toString()}`));

      return this.node;
    } catch (error) {
      console.error('Failed to start bootstrap node:', error);
      await this.stop();
      throw error;
    }
  }

  private async getOrCreatePeerId(): Promise<PeerId> {
    if (BOOTSTRAP_KEY) {
      try {
        const keyData = JSON.parse(BOOTSTRAP_KEY);
        return await createFromJSON(keyData);
      } catch (error) {
        console.warn('Failed to load peer ID from BOOTSTRAP_KEY, generating new one');
      }
    }
    
    // Generate new peer ID
    const peerId = await createEd25519PeerId();
    console.log('Generated new peer ID:', peerId.toString());
    
    // Log the private key (save this for persistence)
    const privateKey = peerId.privateKey;
    if (privateKey) {
      const keyData = {
        id: peerId.toString(),
        privKey: privateKey.toString('base64'),
        pubKey: peerId.publicKey?.toString('base64') || ''
      };
      console.log('\n🔑 Save this private key to persist your node identity:');
      console.log(JSON.stringify(keyData, null, 2));
      console.log('\nExport it as BOOTSTRAP_KEY environment variable to reuse this identity.\n');
    }
    
    return peerId;
  }

  private setupEventHandlers() {
    if (!this.node) return;

    this.node.connectionManager.addEventListener('peer:connect', (evt: any) => {
      const peerId = evt.detail.remotePeer.toString();
      this.peers.add(peerId);
      this.emit('peer:connected', { id: peerId });
      this.logStatus();
    });

    this.node.connectionManager.addEventListener('peer:disconnect', (evt: any) => {
      const peerId = evt.detail.remotePeer.toString();
      this.peers.delete(peerId);
      this.emit('peer:disconnected', { id: peerId });
      this.logStatus();
    });

    // Log errors
    this.node.addEventListener('error', (err: Error) => {
      console.error('Node error:', err);
    });
  }

  private logStatus() {
    if (!this.isRunning) return;
    console.log(`\n🌐 Connected peers: ${this.peers.size}`);
    if (this.peers.size > 0) {
      console.log('Peers:', Array.from(this.peers).join(', '));
    }
  }

  async stop() {
    if (!this.isRunning) return;
    
    try {
      await this.node.stop();
      this.isRunning = false;
      console.log('\n🛑 Bootstrap node stopped');
    } catch (error) {
      console.error('Error stopping bootstrap node:', error);
      throw error;
    }
  }
}

// Handle process termination
const shutdown = async (bootstrapNode: BootstrapNode) => {
  console.log('\n🛑 Shutting down bootstrap node...');
  try {
    await bootstrapNode.stop();
    process.exit(0);
  } catch (error) {
    console.error('Error during shutdown:', error);
    process.exit(1);
  }
};

// Start the bootstrap node
const main = async () => {
  const bootstrapNode = new BootstrapNode();
  
  process.on('SIGINT', () => shutdown(bootstrapNode));
  process.on('SIGTERM', () => shutdown(bootstrapNode));
  
  try {
    await bootstrapNode.start();
  } catch (error) {
    console.error('Failed to start bootstrap node:', error);
    process.exit(1);
  }
};

main().catch(console.error);
