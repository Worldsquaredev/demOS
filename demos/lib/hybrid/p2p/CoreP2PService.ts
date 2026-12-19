import { createLibp2p, type Libp2pOptions } from 'libp2p';
import type { Libp2p } from '@libp2p/interface-libp2p';
import { webSockets } from '@libp2p/websockets';
import { noise } from '@chainsafe/libp2p-noise';
import { mplex } from '@libp2p/mplex';
import { bootstrap } from '@libp2p/bootstrap';
import { gossipsub, type GossipsubOpts } from '@chainsafe/libp2p-gossipsub';
import { kadDHT } from '@libp2p/kad-dht';
import { mdns } from '@libp2p/mdns';
import { identifyService } from 'libp2p/identify';
import ReliableMessaging, { ReliableMessagingOptions } from './ReliableMessaging';
import ReliablePubSub from './ReliablePubSub';
import { peerIdFromString } from '@libp2p/peer-id';
import { multiaddr, type Multiaddr } from '@multiformats/multiaddr';
import { PeerStore } from './PeerStore';
import { EventEmitter } from 'events';

// Define types for messages
interface Message {
  id: string;
  timestamp: number;
  from: string;
  topic: string;
  data: Uint8Array;
  [key: string]: any;
}

type MessageType = string;

interface PendingMessage {
  id: string;
  peerId: string;
  message: any;
  timestamp: number;
  retries: number;
  timeout: NodeJS.Timeout;
}

// Re-export types for convenience
import type { PeerInfo } from '@libp2p/interface-peer-info';
export type { PeerInfo };
export type { PeerId } from '@libp2p/interface-peer-id';
export type { Multiaddr } from '@multiformats/multiaddr';
export type { PeerDiscovery } from '@libp2p/interface-peer-discovery';

// Define PubSub interface
interface PubSub {
  publish(topic: string, data: Uint8Array): Promise<void>;
  subscribe(topic: string): Promise<void>;
  unsubscribe(topic: string): Promise<void>;
  addEventListener(event: string, handler: EventListener): void;
  removeEventListener(event: string, handler: EventListener): void;
}

// Constants
const MESSAGE_TIMEOUT = 10000; // 10 seconds
const MAX_RETRIES = 3;
const DEFAULT_PEER_DISCOVERY_INTERVAL = 60000; // 1 minute
const PEER_SCORING_UPDATE_INTERVAL = 300000; // 5 minutes
const CONNECTION_CHECK_INTERVAL = 30000; // 30 seconds
const DEFAULT_MAX_CONNECTIONS = 50;
const DEFAULT_MIN_CONNECTIONS = 10;
const DEFAULT_AUTO_DIAL_INTERVAL = 10000; // 10 seconds
const DEFAULT_DHT_QUERY_TIMEOUT = 30000; // 30 seconds
const DEFAULT_MDNS_QUERY_INTERVAL = 10000; // 10 seconds
const DEFAULT_MAX_PEERS_TO_CONNECT = 5; // Maximum number of peers to connect to at once during discovery

// Make TCP transport optional
let tcpTransport: any;

// Function to dynamically import TCP transport
async function initTcpTransport(): Promise<any> {
  try {
    // For environments where TCP is available, we would import it
    // Since we're focusing on browser environments, we'll skip actual import
    // const tcpModule = await import('@libp2p/tcp');
    // return tcpModule.tcp();
    console.log('TCP transport not needed for browser environment');
    return null;
  } catch (error) {
    console.warn('TCP transport not available, using WebSockets only');
    return null;
  }
}

// Define the extended Libp2p type with services
interface Libp2pWithServices extends Libp2p {
  services: {
    pubsub?: GossipSubService;
    dht?: any;
    identify?: any;
  };
  peerId: any;
  getMultiaddrs: () => Multiaddr[];
  getProtocols: () => Promise<string[]>;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  peerStore: any;
  connectionManager: any;
  dial: (peerId: any) => Promise<any>;
  dialProtocol: (peerId: any, protocol: string) => Promise<any>;
  handle: (protocol: string, handler: (data: any) => void) => void;
  hangUp: (peerId: string) => Promise<void>;
  addEventListener: (event: string, handler: EventListener) => void;
  removeEventListener: (event: string, handler: EventListener) => void;
}

// Events
export enum P2PEvents {
  MESSAGE_RECEIVED = 'message:received',
  MESSAGE_DELIVERED = 'message:delivered',
  MESSAGE_FAILED = 'message:failed',
  PEER_CONNECTED = 'peer:connected',
  PEER_DISCONNECTED = 'peer:disconnected',
  PEER_DISCOVERED = 'peer:discovered',
  ERROR = 'error'
}

// Define the interface for our pubsub service with start/stop methods
interface GossipSubService extends PubSub {
  start?(): Promise<void>;
  stop?(): Promise<void>;
}

// Define the interface for our CoreP2PService options
export interface CoreP2PServiceOptions {
  /** List of multiaddrs to listen on */
  listenAddresses: string[];
  /** List of bootstrap peer multiaddrs */
  bootstrapPeers: string[];
  /** DHT configuration */
  dht?: {
    /** Enable DHT for peer and content routing */
    enabled: boolean;
    /** DHT mode: 'client' or 'server' */
    mode?: 'client' | 'server';
    /** Query timeout in milliseconds */
    queryTimeout?: number;
    /** Maximum number of providers to find */
    maxProviders?: number;
    /** Bootstrap DHT with known peers */
    bootstrapDHT?: boolean;
  };
  /** mDNS configuration */
  mdns?: {
    /** Enable mDNS for local peer discovery */
    enabled: boolean;
    /** Query interval in milliseconds */
    queryInterval?: number;
    /** Service tag to advertise/discover */
    serviceTag?: string;
  };
  /** Enable auto-relay for NAT traversal */
  enableAutoRelay?: boolean;
  /** Enable NAT manager for external address discovery */
  enableNATManager?: boolean;
  /** Enable metrics collection */
  enableMetrics?: boolean;
  /** Enable debug logging */
  debug?: boolean;
  /** Enable DHT for peer discovery */
  enableDHT?: boolean;
  /** Enable mDNS for local peer discovery */
  enableMDNS?: boolean;
  /** Connection manager settings */
  connectionManager?: {
    minConnections?: number;
    maxConnections?: number;
    autoDialInterval?: number;
  };
  /** Message reliability settings */
  messageReliability?: {
    /** Timeout for message delivery in ms */
    timeout?: number;
    /** Maximum number of retry attempts */
    maxRetries?: number;
    /** Enable message deduplication */
    deduplicate?: boolean;
  };
  /** Peer management settings */
  peerManagement?: {
    /** Enable persistent peer storage */
    persistentStorage?: boolean;
    /** Interval for peer discovery in ms */
    discoveryInterval?: number;
    /** Maximum number of peers to maintain */
    maxPeers?: number;
    /** Maximum number of peers to connect to at once during discovery */
    maxPeersToConnect?: number;
    /** Prioritize peers with higher scores when connecting */
    prioritizeByScore?: boolean;
  };
}

// This interface is already defined above
/**
 * CoreP2PService provides P2P networking capabilities using libp2p with enhanced reliability
 */
export class CoreP2PService extends EventEmitter {
  private node: Libp2pWithServices | null = null;
  private peerStore: PeerStore = new PeerStore();
  private options: CoreP2PServiceOptions;
  private messageCache: Map<string, { timestamp: number; data: any }> = new Map();
  private pendingMessages: Map<string, { resolve: Function; reject: Function; timer: NodeJS.Timeout }> = new Map();
  private discoveryInterval: NodeJS.Timeout | null = null;
  private connectionCheckInterval: NodeJS.Timeout | null = null;
  private peerScoringInterval: NodeJS.Timeout | null = null;
  private connectedPeerIds: Set<string> = new Set();
  private peerMap: Map<string, any> = new Map();
  private isInitialized = false;
  private reliableMessaging: ReliableMessaging | null = null;
  private reliablePubSub: ReliablePubSub | null = null;
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  /**
   * Log a message with timestamp (only if debug is enabled)
   */
  private log(message: string, ...args: any[]): void {
    if (this.options.debug) {
      console.log(`[CoreP2PService] ${message}`, ...args);
    }
  }
  
  /**
   * Log an error message with timestamp (always logged)
   */
  private error(message: string, ...args: any[]): void {
    console.error(`[${new Date().toISOString()}] [CoreP2PService] ${message}`, ...args);
  }

  /**
   * Update peer scores based on connection history and other metrics
   */
  private async updatePeerScores(): Promise<void> {
    if (!this.node) {
      this.error('Cannot update peer scores: node is not available');
      return;
    }
    
    try {
      // Get all known peers
      const peers = await this.getKnownPeers();
      
      // For each peer, update their score based on various factors
      for (const peer of peers) {
        const peerId = peer.id.toString();
        
        // Check if the peer is currently connected
        const isConnected = this.connectedPeerIds.has(peerId);
        
        // If connected, record a connection success
        if (isConnected) {
          this.peerStore.recordConnectionSuccess(peerId);
        }
        
        if (this.options.debug) {
          const score = this.peerStore.getPeerScore(peerId);
          this.log(`Updated score for peer ${peerId}: ${score} (connected: ${isConnected})`);
        }
      }
    } catch (err) {
      this.error('Error updating peer scores:', err);
    }
  }

  constructor(options: CoreP2PServiceOptions) {
    super();
    this.options = {
      ...{
        listenAddresses: [],
        bootstrapPeers: [],
        enableDHT: false,
        enableMDNS: true,
        debug: false,
        connectionManager: {
          minConnections: DEFAULT_MIN_CONNECTIONS,
          maxConnections: DEFAULT_MAX_CONNECTIONS,
          autoDialInterval: DEFAULT_AUTO_DIAL_INTERVAL
        },
        messageReliability: {
          timeout: MESSAGE_TIMEOUT,
          maxRetries: MAX_RETRIES,
          deduplicate: true
        },
        peerManagement: {
          persistentStorage: true,
          discoveryInterval: DEFAULT_PEER_DISCOVERY_INTERVAL,
          maxPeersToConnect: DEFAULT_MAX_PEERS_TO_CONNECT,
          prioritizeByScore: true
        }
      },
      ...options
    };

    // Initialize PeerStore
    this.peerStore.start().catch(err => {
      console.error('Failed to initialize PeerStore:', err);
    });
  }

  /**
   * Start the P2P service
   */
  public async start(): Promise<void> {
    if (this.node) {
      return; // Already started
    }
    
    // Initialize TCP transport if needed
    if (!tcpTransport) {
      tcpTransport = await initTcpTransport();
    }
  
    // Create array of transports, always including WebSockets
    const transports = [webSockets()];
  
    // Add TCP transport if available (for non-browser environments)
    if (tcpTransport) {
      transports.push(tcpTransport);
    }
  
    if (this.options.debug) {
      this.log(`Initializing with ${transports.length} transport(s): WebSockets${tcpTransport ? ' and TCP' : ''}`);
    }

    const config: Libp2pOptions = {
      addresses: {
        listen: this.options.listenAddresses,
      },
      transports: transports, // Ensure proper array assignment
      connectionEncryption: [noise()],
      streamMuxers: [mplex()],
      peerDiscovery: [
        bootstrap({
          list: this.options.bootstrapPeers,
          timeout: 5000, // 5 second timeout
          ...(this.options.bootstrapPeers.length === 0 ? { enabled: false } : {}),
        }),
        ...(this.options.enableMDNS ? [mdns()] : []),
      ],
      connectionManager: {
        minConnections: this.options.connectionManager?.minConnections || DEFAULT_MIN_CONNECTIONS,
        maxConnections: this.options.connectionManager?.maxConnections || DEFAULT_MAX_CONNECTIONS,
        autoDialInterval: this.options.connectionManager?.autoDialInterval || DEFAULT_AUTO_DIAL_INTERVAL,
      },
      services: {
        identify: identifyService(),
        ...(this.options.enableDHT ? {
          dht: kadDHT({
            clientMode: this.options.dht?.mode === 'client',
            // validators and selectors are not standard options in newer versions
            // validators: {},
            // selectors: {},
          })
        } : {}),
        pubsub: gossipsub({
          emitSelf: false,
          allowPublishToZeroTopicPeers: true,
          // Using default message ID function provided by gossipsub
          // This is the recommended approach for newer versions
        }),
      },
    };

    // Create and start the node
    this.node = await createLibp2p(config) as Libp2pWithServices;
    await this.node.start();

    // Register direct message protocol handler
    this.node.handle('/demos/1.0.0', this.handleDirectMessage.bind(this));
    this.isInitialized = true;

    // Initialize reliable messaging
    this.reliableMessaging = new ReliableMessaging(this, {
      ackTimeout: this.options.messageReliability?.timeout,
      maxRetries: this.options.messageReliability?.maxRetries,
      deduplicate: this.options.messageReliability?.deduplicate,
      debug: this.options.debug
    });
    
    // Initialize reliable pubsub
    this.reliablePubSub = new ReliablePubSub(this, {
      ackTimeout: this.options.messageReliability?.timeout,
      maxRetries: this.options.messageReliability?.maxRetries,
      deduplicate: this.options.messageReliability?.deduplicate,
      debug: this.options.debug
    });
    
    // Initialize reliable pubsub
    this.reliablePubSub = new ReliablePubSub(this, {
      ackTimeout: this.options.messageReliability?.timeout,
      maxRetries: this.options.messageReliability?.maxRetries,
      deduplicate: this.options.messageReliability?.deduplicate,
      debug: this.options.debug
    });
    
    // Initialize peer tracking and discovery
    this.initializePeerTracking();
    this.initializeDiscovery();
    this.initializeConnectionManagement();

    if (this.options.debug) {
      this.log(`P2P Service started with ID: ${this.node.peerId.toString()}`);
      this.log(`Listening on: ${this.node.getMultiaddrs().map(addr => addr.toString()).join('\n')}`);
    }
  }

  /**
   * Stop the P2P service
   */
  public async stop(): Promise<void> {
    if (!this.node) {
      return; // Already stopped
    }

    // Clear intervals
    if (this.discoveryInterval) clearInterval(this.discoveryInterval);
    if (this.connectionCheckInterval) clearInterval(this.connectionCheckInterval);
    if (this.peerScoringInterval) clearInterval(this.peerScoringInterval);
    
    // Stop reliable pubsub if initialized
    if (this.reliablePubSub) {
      this.reliablePubSub = null;
    }
    
    // Stop reliable messaging if initialized
    if (this.reliableMessaging) {
      this.reliableMessaging = null;
    }
    
    // Stop all services
    await this.node.stop();
    this.node = null;
    this.isInitialized = false;
    this.peerMap.clear();
    
    if (this.options.debug) {
      this.log('P2P Service stopped');
    }
  }

  /**
   * Check if the service is running
   */
  public isRunning(): boolean {
    return this.node !== null && this.isInitialized;
  }

  /**
   * Get the current peer ID as a string
   */
  public getPeerId(): string {
    if (!this.node) {
      throw new Error('Service not started');
    }
    return this.node.peerId.toString();
  }

  /**
   * Get the current peer info
   */
  public async getPeerInfo(): Promise<PeerInfo> {
    if (!this.node) {
      throw new Error('Service not started');
    }
    
    // Get protocols and ensure they're an array before creating a Set
    const protocols = await this.node.getProtocols();
    
    return {
      id: this.node.peerId.toString(),
      multiaddrs: this.node.getMultiaddrs().map(addr => addr.toString()),
      protocols: Array.from(new Set(protocols))
    };
  }

  /**
   * Get information about connected peers
   */
  public getConnectedPeers(): any[] {
    if (!this.node) return [];
    
    // Use connectionManager to get connected peers instead of getPeers
    const connections = this.node.connectionManager.getConnections();
    const peerMap = new Map<string, any[]>();
    
    // Group connections by peer ID
    for (const conn of connections) {
      const peerId = conn.remotePeer.toString();
      if (!peerMap.has(peerId)) {
        peerMap.set(peerId, []);
      }
      peerMap.get(peerId)?.push(conn);
    }
    
    // Convert to peer info objects
    return Array.from(peerMap.entries()).map(([peerIdStr, conns]: [string, any[]]) => {
      return {
        id: peerIdStr,
        multiaddrs: conns.flatMap((conn: any) => 
          conn.remoteAddr ? [conn.remoteAddr.toString()] : []
        ),
        protocols: Array.from(
          new Set(conns.flatMap((conn: any) => 
            conn.remoteAddr?.stringTuples ? 
              conn.remoteAddr.stringTuples().map((t: any) => t[0]) : []
          ).filter(Boolean))
        ) as string[],
        connection: {
          status: 'connected',
          lastSeen: Math.max(...conns.map((c: any) => c.timeline?.timestamp || Date.now()))
        }
      };
    });
  }

  /**
   * Get information about known peers (connected and discovered)
   */
  public getKnownPeers(): any[] {
    const connectedPeers = new Map<string, any>(
      this.getConnectedPeers().map((p: any) => [p.id, p])
    );
    
    // Get all peer IDs from the peer store
    // Since getPeersForConnections might not exist in all versions,
    // we'll use a more compatible approach
    try {
      // Try to get all peers from the peer store
      const peerIds = this.node?.peerStore.peers.keys();
      if (peerIds) {
        for (const peerId of peerIds) {
          const peerIdStr = peerId.toString();
          if (!connectedPeers.has(peerIdStr)) {
            const score = this.peerStore.getPeerScore(peerIdStr) || 0;
            connectedPeers.set(peerIdStr, {
              id: peerIdStr,
              multiaddrs: [],
              protocols: [],
              connection: {
                status: 'discovered',
                lastSeen: Date.now(),
                score: score
              }
            });
          }
        }
      }
    } catch (err: any) {
      // Fallback if the above approach doesn't work
      this.log('Error getting known peers:', err);
    }
    
    return Array.from(connectedPeers.values());
  }

  /**
   * Connect to a peer by multiaddr
   */
  public async connect(addr: string | Multiaddr): Promise<void> {
    if (!this.node) {
      throw new Error('Service not started');
    }
    
    try {
      await this.node.dial(addr);
      if (this.options.debug) {
        this.log(`Successfully connected to ${addr}`);
      }
    } catch (error: unknown) {
      if (this.options.debug) {
        this.error(`Failed to connect to ${addr}: ${error instanceof Error ? error.message : String(error)}`);
      }
      throw error;
    }
  }

  /**
   * Disconnect from a peer
   */
  public async disconnect(peerId: string): Promise<void> {
    if (!this.node) {
      throw new Error('Service not started');
    }
    
    const peer = this.node.peerStore.get(peerId);
    if (!peer) return;
    
    const connections = this.node.connectionManager.getConnections(peer.id);
    await Promise.all(connections.map(conn => conn.close()));
    
    if (this.options.debug) {
      this.log(`Disconnected from ${peerId}`);
    }
  }

  /**
   * Send a direct message to a specific peer
   * @param peerId The ID of the peer to send the message to
   * @param message The message to send
   * @param options Options for message delivery
   */
  public async sendDirectMessage(peerId: string, message: any, options: { reliable?: boolean } = {}): Promise<void> {
    if (!this.node) {
      throw new Error('P2P service not started');
    }

    try {
      // Ensure the message has required fields
      const messageToSend = {
        id: message.id || `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        timestamp: message.timestamp || Date.now(),
        ...message,
      };

      // Use ReliableMessaging for reliable delivery if requested
      if (options.reliable && this.reliableMessaging) {
        // Extract the message type or use a default
        const messageType = message.type || 'direct';
        
        // Use ReliableMessaging to send the message with acknowledgment
        await this.reliableMessaging.sendReliable(messageType, messageToSend, peerId);
        
        // Message was delivered and acknowledged
        this.emit(P2PEvents.MESSAGE_DELIVERED, { peerId, message: messageToSend });
        return;
      }

      // Otherwise use direct delivery without acknowledgment
      const peer = await this.node.peerStore.get(peerId);
      if (!peer) {
        throw new Error(`Peer ${peerId} not found`);
      }

      const stream = await this.node.dialProtocol(peer.id, '/demos/1.0.0');
      await stream.sink([new TextEncoder().encode(JSON.stringify(messageToSend))]);
      
      // Emit message delivered event
      this.emit(P2PEvents.MESSAGE_DELIVERED, { peerId, message: messageToSend });
    } catch (error) {
      this.emit(P2PEvents.MESSAGE_FAILED, { peerId, message, error });
      throw error;
    }
  }

  /**
   * Handle incoming direct message streams for protocol '/demos/1.0.0'
   */
  private async handleDirectMessage({ stream, connection }: { stream: any; connection: any }): Promise<void> {
    const decoder = new TextDecoder();
    try {
      for await (const chunk of stream.source) {
        const msgStr = decoder.decode(chunk);
        let msg: any;
        try {
          msg = JSON.parse(msgStr);
        } catch (err) {
          this.error('Received malformed direct message:', err);
          continue;
        }
        const fromPeer = connection?.remotePeer?.toString?.() || 'unknown';
        this.emit(P2PEvents.MESSAGE_RECEIVED, { peerId: fromPeer, message: msg });
        if (this.reliableMessaging) {
          this.reliableMessaging.emit('message', msg);
        }
      }
    } catch (err) {
      this.error('Error handling direct message stream:', err);
    } finally {
      if (stream?.close) {
        try { await stream.close(); } catch {}
      }
    }
  }

  /**
   * Initialize peer tracking
   */
  private initializePeerTracking(): void {
    if (!this.node) return;

    // Set up event listeners for peer connections
    this.node.connectionManager.addEventListener('peer:disconnect', (evt: any) => {
      const remotePeer = evt.detail.remotePeer.toString();
      this.connectedPeerIds.delete(remotePeer);
      this.emit('peer:disconnect', remotePeer);
      if (this.options.debug) {
        this.log(`Disconnected from peer: ${remotePeer}`);
      }
    });
    this.node.connectionManager.addEventListener('peer:connect', (evt: any) => {
      const remotePeer = evt.detail.remotePeer.toString();
      this.connectedPeerIds.add(remotePeer);
      
      // Record connection success in peer store
      this.peerStore.recordConnectionSuccess(remotePeer).catch(err => {
        this.error('Error recording connection success:', err);
      });
      
      this.emit('peer:connect', remotePeer);
      if (this.options.debug) {
        this.log(`Connected to peer: ${remotePeer}`);
      }
    });  
    // Set up event listener for new peers discovered
    this.node.addEventListener('peer:discovery', async (evt: any) => {
      const peerId = evt.detail.id.toString();
      
      try {
        // Get the peer info from the node's peer store if available
        const nodePeerInfo = await this.node?.peerStore.get(evt.detail.id);
        
        const peerData = {
          id: peerId,
          multiaddrs: nodePeerInfo?.addresses?.map((a: any) => a.multiaddr.toString()) || [],
          protocols: nodePeerInfo?.protocols || [],
        };
        
        // Add to our local collection of known peers
        this.peerMap.set(peerId, peerData);
        
        // Save to our PeerStore
        await this.peerStore.save(peerId, {
          multiaddrs: peerData.multiaddrs,
          protocols: peerData.protocols,
          lastSeen: Date.now()
        });
        
        if (this.options.debug) {
          this.log(`Discovered new peer: ${peerId}`);
        }
        
        this.emit('peer:discovery', peerData);
      } catch (err) {
        this.error(`Error processing discovered peer ${peerId}:`, err);
      }
    });  
  }
  
  /**
   * Initialize connection management
   * Sets up periodic connection checks and maintenance
   */
  private initializeConnectionManagement(): void {
    if (!this.node) return;
    
    // Set up periodic connection check and maintenance
    this.connectionCheckInterval = setInterval(() => {
      this.maintainConnections();
    }, CONNECTION_CHECK_INTERVAL);
    
    // Set up periodic peer scoring updates
    this.peerScoringInterval = setInterval(() => {
      // Update peer scores based on connection history
      if (this.options.debug) {
        this.log('Updating peer scores');
      }
      
      // Prune excess connections if we're over the limit
      const maxConnections = this.options.connectionManager?.maxConnections || DEFAULT_MAX_CONNECTIONS;
      const currentConnections = this.connectedPeerIds.size;
      
      if (currentConnections > maxConnections) {
        const excessConnections = currentConnections - maxConnections;
        this.pruneConnections(excessConnections);
      }
    }, PEER_SCORING_UPDATE_INTERVAL);
  }
  
  /**
   * Maintain connections to ensure we have a healthy number of peers
   */
  private async maintainConnections(): Promise<void> {
    if (!this.node) return;
    
    try {
      // Get current connection count
      const currentConnections = this.connectedPeerIds.size;
      
      // Get target connection count from options or use default
      const minConnections = this.options.connectionManager?.minConnections || DEFAULT_MIN_CONNECTIONS;
      
      if (currentConnections < minConnections) {
        // We need more connections
        const connectionsNeeded = minConnections - currentConnections;
        
        if (this.options.debug) {
          this.log(`Maintaining connections: have ${currentConnections}, need ${minConnections}, connecting to ${connectionsNeeded} more peers`);
        }
        
        // Get peers to connect to from peer store, sorted by score
        const peersToConnect = this.peerStore.getPeersForConnections(connectionsNeeded);
        
        // Connect to each peer
        for (const peerInfo of peersToConnect) {
          if (!this.connectedPeerIds.has(peerInfo.id)) {
            try {
              // Try to dial the peer using any available multiaddrs
              if (peerInfo.multiaddrs && peerInfo.multiaddrs.length > 0) {
                for (const addrStr of peerInfo.multiaddrs) {
                  try {
                    await this.node.dial(addrStr);
                    // Record successful connection
                    this.peerStore.recordConnectionSuccess(peerInfo.id);
                    
                    if (this.options.debug) {
                      this.log(`Connected to peer ${peerInfo.id} at ${addrStr}`);
                    }
                    
                    // Successfully connected, move to next peer
                    break;
                  } catch (err) {
                    // Try next multiaddr
                    if (this.options.debug) {
                      this.error(`Failed to connect to peer ${peerInfo.id} at ${addrStr}: ${err.message}`);
                    }
                  }
                }
              }
            } catch (err) {
              // Record connection failure
              this.peerStore.recordConnectionFailure(peerInfo.id);
              
              if (this.options.debug) {
                this.error(`Failed to connect to peer ${peerInfo.id}: ${err.message}`);
              }
            }
          }
        }
      }
    } catch (err) {
      this.error(`Error maintaining connections: ${err.message}`);
    }
  }
  
  /**
   * Prune excess connections to stay within limits
   * @param count Number of connections to prune
   */
  private async pruneConnections(count: number): Promise<void> {
    if (!this.node || count <= 0) return;
    
    try {
      if (this.options.debug) {
        this.log(`Pruning ${count} connections`);
      }
      
      // Get list of connected peers sorted by score (lowest first)
      const peerIds = Array.from(this.connectedPeerIds);
      const scoredPeers = peerIds
        .map(peerId => ({
          id: peerId,
          score: this.peerStore.getPeerScore(peerId) || 0
        }))
        .sort((a, b) => a.score - b.score);
      
      // Take the lowest scoring peers up to the count we need to prune
      const peersToDisconnect = scoredPeers.slice(0, count);
      
      // Disconnect from each peer
      for (const { id } of peersToDisconnect) {
        try {
          await this.node.hangUp(id);
          
          if (this.options.debug) {
            this.log(`Disconnected from peer ${id} to stay within connection limits`);
          }
        } catch (err) {
          this.error(`Failed to disconnect from peer ${id}: ${err.message}`);
        }
      }
    } catch (err) {
      this.error(`Error pruning connections: ${err.message}`);
    }
  }

  /**
   * Initialize peer discovery
   */
  private async initializeDiscovery(): Promise<void> {
    if (!this.node) return;
    
    // Set up peer discovery event listener
    this.node.addEventListener('peer:discovery', async (evt: any) => {
      const peerId = evt.detail.id.toString();
      
      try {
        // Save to our PeerStore
        await this.peerStore.save(peerId, {
          multiaddrs: [],
          protocols: [],
          metadata: {
            discoveredAt: Date.now(),
            source: 'dht'
          },
          lastSeen: Date.now()
        });
        
        if (this.options.debug) {
          this.log(`Discovered new peer: ${peerId}`);
        }
      } catch (err) {
        this.error(`Error saving discovered peer: ${err}`);
      }
    });
    
    // Attempt to connect to new peers, but limit the number of simultaneous connections
    const maxPeersToConnect = this.options.peerManagement?.maxPeersToConnect || DEFAULT_MAX_PEERS_TO_CONNECT;
    
    // Get peers from PeerStore that are candidates for dialing
    const peerInfos = await this.peerStore.getPeersForDialing(maxPeersToConnect * 2);
    
    // Filter out already connected peers
    const currentConnectedPeers = new Set(
      this.node.connectionManager.getConnections().map((conn: { remotePeer: { toString: () => string } }) => conn.remotePeer.toString())
    );
    const newPeers = peerInfos
      .filter(peer => !currentConnectedPeers.has(peer.id.toString()));
    
    // If we're prioritizing by score, sort peers by their score
    // (Note: PeerStore.getPeersForDialing already sorts by score, but we keep this for clarity)
    let peersToConnect = newPeers;
    
    // Take only the number we want to connect to
    peersToConnect = peersToConnect.slice(0, maxPeersToConnect);
    
    if (peersToConnect.length > 0 && this.options.debug) {
      this.log(`Attempting to connect to ${peersToConnect.length} new peers discovered via PeerStore`);
    }
    
    // Connect to selected peers
    const connectionPromises = peersToConnect.map(peer => {
      const peerId = peer.id.toString();
      return this.connect(peerId)
        .then(() => {
          if (this.options.debug) {
            this.log(`Successfully connected to peer ${peerId} from PeerStore`);
          }
          // Update last dialed time in PeerStore
          return this.peerStore.updatePeerDialed(peerId, true);
        })
        .catch(err => {
          this.error(`Failed to connect to peer ${peerId} from PeerStore: ${err.message}`);
          // Update dial failure in PeerStore
          return this.peerStore.updatePeerDialed(peerId, false);
        });
    });
    
    // Wait for all connection attempts to complete
    await Promise.allSettled(connectionPromises);
    
    // Get all current connections
    const connections = this.node.connectionManager.getConnections();
    
    // Map connections to peers with scores
    const connectedPeers = await Promise.all(connections.map(async (conn: any) => {
      const peerId = conn.remotePeer.toString();
      const score = await this.peerStore.getPeerScore(peerId);
      return { peerId, score, conn };
    }));
    
    // Create a set of bootstrap peer IDs to avoid disconnecting from them if possible
    const bootstrapPeerIds = new Set(
      this.options.bootstrapPeers
        .map(addr => {
          try {
            const ma = multiaddr(addr);
            const peerIdStr = ma.getPeerId();
            return peerIdStr;
          } catch (e) {
            return null;
          }
        })
        .filter(Boolean)
    );
    
    // Calculate how many connections to prune if we're over the max
    const maxConnections = this.options.peerManagement?.maxConnections || DEFAULT_MAX_CONNECTIONS;
    const currentConnectionCount = connections.length;
    const count = currentConnectionCount > maxConnections ? currentConnectionCount - maxConnections : 0;
    
    // If we don't need to prune any connections, we're done
    if (count <= 0) {
      return;
    }
    
    if (this.options.debug) {
      this.log(`Pruning ${count} connections to stay within limit of ${maxConnections}`); 
    }
    
    // Sort peers by score (ascending) - we disconnect lowest scoring peers first
    const sortedPeers = [...connectedPeers].sort((a, b) => a.score - b.score);
    
    // Prioritize non-bootstrap peers for disconnection
    const peersToDisconnect = sortedPeers
      .filter(p => !bootstrapPeerIds.has(p.peerId))
      .slice(0, count);
    
    // If we still need to disconnect more peers, include bootstrap peers
    if (peersToDisconnect.length < count) {
      const remainingCount = count - peersToDisconnect.length;
      const bootstrapPeersToDisconnect = sortedPeers
        .filter(p => bootstrapPeerIds.has(p.peerId))
        .slice(0, remainingCount);
      
      peersToDisconnect.push(...bootstrapPeersToDisconnect);
    }
    
    // Disconnect peers
    for (const peer of peersToDisconnect) {
      try {
        this.log(`Pruning connection to peer: ${peer.peerId} (score: ${peer.score})`);
        await this.disconnect(peer.peerId);
        // Record this as a connection failure to slightly penalize the peer
        // This helps prevent constant connect/disconnect cycles with the same peers
        await this.peerStore.recordConnectionFailure(peer.peerId);
      } catch (error) {
        this.error(`Failed to disconnect from peer ${peer.peerId}:`, error);
      }
    }
  }

  // getPeerId() is already implemented above

  /**
   * Publish a message to a topic
   * @param topic Topic to publish to
   * @param data Data to publish (can be string, object, or Uint8Array)
   * @param options Options for publishing
   */
  async publish(topic: string, data: Uint8Array | any, options: { reliable?: boolean } = {}): Promise<void> {
    if (!this.node) {
      throw new Error('Service not started');
    }
    
    // Encode data
    const dataToPublish = data instanceof Uint8Array ? data : new TextEncoder().encode(typeof data === 'string' ? data : JSON.stringify(data));
    
    if (options.reliable) {
      if (this.reliablePubSub) {
        // Use the reliable pubsub implementation
        await this.reliablePubSub.publish(topic, dataToPublish);
        
        if (this.options.debug) {
          this.log(`Published reliable message to topic ${topic} with acknowledgment tracking`);
        }
      } else if (this.reliableMessaging) {
        // Fall back to the old method if reliablePubSub is not available
        // For reliable messaging, we send directly to all connected peers
        // and also publish to the topic for any peers we might not be connected to
        const connectedPeers = await this.getConnectedPeers();
        const broadcastPromises = connectedPeers.map(peer => 
          this.reliableMessaging?.sendReliable(topic, dataToPublish, peer.id.toString())
        );
        
        await Promise.allSettled(broadcastPromises);
        await this.node.services.pubsub.publish(topic, dataToPublish);
        
        if (this.options.debug) {
          this.log(`Published reliable message to topic ${topic} and directly to ${connectedPeers.length} peers (fallback method)`);
        }
      } else {
        // If neither reliable method is available, fall back to standard publish
        await this.node.services.pubsub.publish(topic, dataToPublish);
        this.log(`WARNING: Reliable publish requested but reliability services not available. Using standard publish for topic ${topic}`);
      }
    } else {
      // Standard publish
      await this.node.services.pubsub.publish(topic, dataToPublish);
      
      if (this.options.debug) {
        this.log(`Published message to topic ${topic}`);
      }
    }
  }

  /**
   * Subscribe to a topic
   * @param topic Topic to subscribe to
   * @param handler Handler function to call when a message is received
   * @param options Options for subscription
   * @returns Function to unsubscribe
   */
  async subscribe(topic: string, handler: (data: Uint8Array, from: string, topic: string) => void, options: { reliable?: boolean } = {}): Promise<() => Promise<void>> {
    if (!this.node) {
      throw new Error('Service not started');
    }
    
    if (options.reliable && this.reliablePubSub) {
      // Use reliable pubsub for subscription with acknowledgments and deduplication
      const unsubscribe = await this.reliablePubSub.subscribe(topic, handler);
      
      if (this.options.debug) {
        this.log(`Subscribed to topic ${topic} with reliability features`);
      }
      
      return unsubscribe;
    } else {
      // Standard subscription
      // Create a message handler that filters by topic
      const messageHandler = (event: CustomEvent<Message>) => {
        if (event.detail.topic === topic) {
          // Call the handler with the message data, sender, and topic
          handler(event.detail.data, event.detail.from.toString(), event.detail.topic);
        }
      };
      
      // Subscribe to the topic
      await this.node.services.pubsub.subscribe(topic);
      
      // Add the event listener
      this.node.services.pubsub.addEventListener('message', messageHandler);
      
      if (this.options.debug) {
        this.log(`Subscribed to topic ${topic}${options.reliable ? ' (reliable requested but using standard - ReliablePubSub not available)' : ''}`);
      }
      
      // Return a function to unsubscribe
      return async () => {
        this.node.services.pubsub.removeEventListener('message', messageHandler);
        await this.node.services.pubsub.unsubscribe(topic);
        
        if (this.options.debug) {
          this.log(`Unsubscribed from topic ${topic}`);
        }
      };
    }
  }
}
