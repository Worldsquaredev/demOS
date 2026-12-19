import { EventEmitter } from 'events';
import type { PeerId } from '@libp2p/interface-peer-id'; // Use this everywhere for PeerId
// WINDOWS/LINUX CASE SENSITIVITY WARNING:
// Ensure ALL imports for '@libp2p/kad-dht' use EXACT casing everywhere in the project. Do a global search and replace if needed.
import { Multiaddr } from '@multiformats/multiaddr';
import { Libp2p } from 'libp2p';
import { PeerScore } from './PeerManagerV2';
import logger from '../utils/logger';

export interface DiscoveredPeer {
  id: PeerId;
  multiaddrs: Multiaddr[];
  score?: number;
  lastSeen?: number;
}

export interface DiscoveryOptions {
  /**
   * Enable DHT-based discovery
   * @default true
   */
  enableDHT?: boolean;
  
  /**
   * Enable mDNS discovery for local network
   * @default true
   */
  enableMDNS?: boolean;
  
  /**
   * Enable bootstrap peer discovery
   * @default true
   */
  enableBootstrap?: boolean;
  
  /**
   * List of bootstrap peer addresses
   */
  bootstrapPeers?: string[];
  
  /**
   * Time between discovery cycles (ms)
   * @default 30000
   */
  discoveryInterval?: number;
  
  /**
   * Maximum number of peers to discover per cycle
   * @default 20
   */
  maxPeersPerCycle?: number;
}

export class EnhancedPeerDiscovery extends EventEmitter {
  private node: Libp2p;
  private options: Required<DiscoveryOptions>;
  private discoveryInterval: NodeJS.Timeout | null = null;
  private discoveredPeers: Map<string, DiscoveredPeer> = new Map();
  private isRunning = false;

  constructor(node: Libp2p, options: DiscoveryOptions = {}) {
    super();
    this.node = node;
    this.options = {
      enableDHT: true,
      enableMDNS: true,
      enableBootstrap: true,
      bootstrapPeers: [],
      discoveryInterval: 30000, // 30 seconds
      maxPeersPerCycle: 20,
      ...options
    };
  }

  async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    
    logger.info('Starting enhanced peer discovery');
    
    // Set up event listeners
    this.setupEventListeners();
    
    // Initial discovery
    await this.discoverPeers();
    
    // Start periodic discovery
    this.discoveryInterval = setInterval(
      () => this.discoverPeers().catch(err => 
        logger.error('Error during peer discovery:', err)
      ),
      this.options.discoveryInterval
    );
    
    logger.info('Enhanced peer discovery started');
  }

  async stop(): Promise<void> {
    if (!this.isRunning) return;
    
    logger.info('Stopping enhanced peer discovery');
    
    if (this.discoveryInterval) {
      clearInterval(this.discoveryInterval);
      this.discoveryInterval = null;
    }
    
    this.removeEventListeners();
    this.isRunning = false;
    
    logger.info('Enhanced peer discovery stopped');
  }

  private setupEventListeners(): void {
    this.node.connectionManager.addEventListener('peer:connect', this.handlePeerConnect);
    this.node.connectionManager.addEventListener('peer:disconnect', this.handlePeerDisconnect);
  }

  private removeEventListeners(): void {
    this.node.connectionManager.removeEventListener('peer:connect', this.handlePeerConnect);
    this.node.connectionManager.removeEventListener('peer:disconnect', this.handlePeerDisconnect);
  }

  private handlePeerConnect = (evt: CustomEvent<{ connection: any }>): void => {
    const { connection } = evt.detail;
    const peerId = connection.remotePeer;
    
    logger.debug(`Connected to peer: ${peerId.toString()}`);
    
    // Update last seen time
    const peer = this.discoveredPeers.get(peerId.toString());
    if (peer) {
      peer.lastSeen = Date.now();
      this.emit('peer:updated', peer);
    }
  };

  private handlePeerDisconnect = (evt: CustomEvent<{ connection: any }>): void => {
    const { connection } = evt.detail;
    const peerId = connection.remotePeer;
    
    logger.debug(`Disconnected from peer: ${peerId.toString()}`);
  };

  async discoverPeers(): Promise<void> {
    if (!this.isRunning) return;
    
    logger.debug('Starting peer discovery cycle');
    
    try {
      const discoveryPromises: Promise<void>[] = [];
      
      if (this.options.enableDHT && this.node.services.dht) {
        discoveryPromises.push(this.discoverViaDHT());
      }
      
      if (this.options.enableMDNS && this.node.services.mdns) {
        discoveryPromises.push(this.discoverViaMDNS());
      }
      
      if (this.options.enableBootstrap && this.options.bootstrapPeers.length > 0) {
        discoveryPromises.push(this.discoverViaBootstrap());
      }
      
      await Promise.all(discoveryPromises);
      
      // Prune old peers
      this.pruneStalePeers();
      
      logger.debug(`Peer discovery cycle completed. Known peers: ${this.discoveredPeers.size}`);
    } catch (error) {
      logger.error('Error during peer discovery:', error);
    }
  }

  private async discoverViaDHT(): Promise<void> {
    try {
      const dht = this.node.services.dht;
      if (!dht) return;
      
      // Find peers that provide a specific service (empty string for any service)
      const peers = await dht.getClosestPeers(new Uint8Array(32));
      
      for await (const peer of peers) {
        await this.handleDiscoveredPeer(peer);
      }
    } catch (error) {
      logger.error('Error discovering peers via DHT:', error);
    }
  }

  private async discoverViaMDNS(): Promise<void> {
    try {
      const mdns = this.node.services.mdns;
      if (!mdns) return;
      
      // MDNS discovery is event-based, just need to wait a bit
      await new Promise(resolve => setTimeout(resolve, 5000));
    } catch (error) {
      logger.error('Error discovering peers via mDNS:', error);
    }
  }

  private async discoverViaBootstrap(): Promise<void> {
    try {
      for (const addr of this.options.bootstrapPeers) {
        try {
          const ma = new Multiaddr(addr);
          const peerIdStr = ma.getPeerId();
          
          if (peerIdStr) {
            const peerId = await this.node.peerIdFromString(peerIdStr);
            await this.handleDiscoveredPeer(peerId);
          }
        } catch (error) {
          logger.error(`Error processing bootstrap peer ${addr}:`, error);
        }
      }
    } catch (error) {
      logger.error('Error discovering bootstrap peers:', error);
    }
  }

  private async handleDiscoveredPeer(peerId: PeerId): Promise<void> {
    try {
      const peerIdStr = peerId.toString();
      
      // Skip if we already know about this peer
      if (this.discoveredPeers.has(peerIdStr)) {
        return;
      }
      
      // Get multiaddrs from peer store
      const peer = await this.node.peerStore.get(peerId);
      
      if (peer && peer.addresses.length > 0) {
        const discoveredPeer: DiscoveredPeer = {
          id: peerId,
          multiaddrs: peer.addresses.map((addr: { multiaddr: Multiaddr }) => addr.multiaddr),
          lastSeen: Date.now(),
          score: 0.5 // Initial score
        };
        
        this.discoveredPeers.set(peerIdStr, discoveredPeer);
        this.emit('peer:discovered', discoveredPeer);
        
        logger.debug(`Discovered new peer: ${peerIdStr} (${peer.addresses.length} addresses)`);
      }
    } catch (error) {
      logger.error(`Error handling discovered peer ${peerId}:`, error);
    }
  }

  private pruneStalePeers(): void {
    const now = Date.now();
    const staleThreshold = 15 * 60 * 1000; // 15 minutes
    
    for (const [peerId, peer] of this.discoveredPeers.entries()) {
      if (now - (peer.lastSeen || 0) > staleThreshold) {
        this.discoveredPeers.delete(peerId);
        this.emit('peer:expired', peer);
        logger.debug(`Pruned stale peer: ${peerId}`);
      }
    }
  }

  getDiscoveredPeers(): DiscoveredPeer[] {
    return Array.from(this.discoveredPeers.values());
  }

  getPeer(peerId: string): DiscoveredPeer | undefined {
    return this.discoveredPeers.get(peerId);
  }

  updatePeerScore(peerId: string, scoreDelta: number): void {
    const peer = this.discoveredPeers.get(peerId);
    if (peer) {
      const currentScore = peer.score || 0;
      const newScore = Math.max(0, Math.min(1, currentScore + scoreDelta));
      peer.score = newScore;
      this.emit('peer:updated', peer);
      logger.debug(`Updated score for peer ${peerId}: ${currentScore} -> ${newScore}`);
    }
  }
}

export default EnhancedPeerDiscovery;
