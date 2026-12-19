import { PeerId } from '@libp2p/interface-peer-id';
import { peerIdFromString } from '@libp2p/peer-id';
import { DBSchema, IDBPDatabase, openDB } from 'idb';

export interface PeerInfo {
  id: string;
  multiaddrs: string[];
  lastSeen: number;
  lastDialed: number | null;
  dialAttempts: number;
  dialBackoff: number;
  score: number;
  protocols: string[];
  metadata: Record<string, any>;
  connectionSuccesses?: number;
  connectionFailures?: number;
  lastConnectionAttempt?: number;
  lastConnectionSuccess?: number;
  lastConnectionFailure?: number;
}

interface PeersDB extends DBSchema {
  peers: {
    key: string;
    value: PeerInfo;
    indexes: {
      'lastSeen': number;
      'score': number;
    };
  };
}

export class PeerStore {
  private db: IDBPDatabase<PeersDB>;
  private readonly STORE_NAME = 'peers' as const;
  private readonly DIAL_BACKOFF_MAX = 60000; // 1 minute
  private readonly DIAL_BACKOFF_BASE = 1000; // 1 second
  private readonly CONNECTION_FAILURE_PENALTY = 5; // Score penalty for connection failures
  private readonly CONNECTION_SUCCESS_REWARD = 2; // Score reward for successful connections

  constructor() {
    this.db = null as unknown as IDBPDatabase<PeersDB>; // Will be initialized in start()
  }

  async start(): Promise<void> {
    this.db = await openDB<PeersDB>('demos-peer-store', 1, {
      upgrade(db: IDBPDatabase<PeersDB>) {
        if (!db.objectStoreNames.contains('peers')) {
          const store = db.createObjectStore('peers', { keyPath: 'id' });
          store.createIndex('lastSeen', 'lastSeen', { unique: false });
          store.createIndex('score', 'score', { unique: false });
        }
      },
    });
  }

  async stop(): Promise<void> {
    if (this.db) {
      this.db.close();
    }
  }

  async has(peerId: PeerId | string): Promise<boolean> {
    const id = typeof peerId === 'string' ? peerId : peerId.toString();
    return !!(await this.db.get('peers', id));
  }

  async get(peerId: PeerId | string): Promise<PeerInfo | null> {
    const id = typeof peerId === 'string' ? peerId : peerId.toString();
    const result = await this.db.get('peers', id);
    return result || null;
  }

  async save(peerId: PeerId | string, data: Partial<PeerInfo>): Promise<void> {
    const id = typeof peerId === 'string' ? peerId : peerId.toString();
    const existing = (await this.get(id)) || {
      id,
      multiaddrs: [],
      lastSeen: 0,
      lastDialed: null,
      dialAttempts: 0,
      dialBackoff: 0,
      score: 0,
      protocols: [],
      metadata: {},
      connectionSuccesses: 0,
      connectionFailures: 0,
      lastConnectionAttempt: 0,
      lastConnectionSuccess: 0,
      lastConnectionFailure: 0,
    };

    const updated: PeerInfo = {
      ...existing,
      ...data,
      id, // Ensure ID is preserved
    };

    await this.db.put('peers', updated);
  }

  async delete(peerId: PeerId | string): Promise<void> {
    const id = typeof peerId === 'string' ? peerId : peerId.toString();
    await this.db.delete('peers', id);
  }

  async recordDialSuccess(peerId: PeerId | string): Promise<void> {
    const now = Date.now();
    await this.save(peerId, {
      lastDialed: now,
      dialAttempts: 0,
      dialBackoff: 0,
      lastSeen: now,
      score: Math.min(100, ((await this.get(peerId))?.score || 0) + 1),
    });
  }

  /**
   * Update peer dial metrics based on a dial attempt outcome
   * @param peerId The peer ID that was dialed
   * @param success Whether the dial attempt succeeded
   */
  async updatePeerDialed(peerId: PeerId | string, success: boolean): Promise<void> {
    if (success) {
      await this.recordDialSuccess(peerId);
    } else {
      await this.recordDialFailure(peerId);
    }
  }

  async recordDialFailure(peerId: PeerId | string): Promise<number> {
    const peer = await this.get(peerId);
    if (!peer) return 0;

    const now = Date.now();
    const attempts = (peer.dialAttempts || 0) + 1;
    const backoff = Math.min(
      this.DIAL_BACKOFF_MAX,
      this.DIAL_BACKOFF_BASE * Math.pow(2, attempts - 1)
    );

    await this.save(peerId, {
      dialAttempts: attempts,
      dialBackoff: backoff,
      lastDialed: now,
      score: Math.max(-100, (peer.score || 0) - 1),
    });

    return backoff;
  }

  async getPeersByScore(limit = 100): Promise<PeerInfo[]> {
    const peers = await this.db.getAll('peers');
    return peers
      .sort((a: PeerInfo, b: PeerInfo) => (b.score || 0) - (a.score || 0))
      .slice(0, limit);
  }

  async getPeersForDialing(limit = 10): Promise<PeerInfo[]> {
    const now = Date.now();
    const peers = await this.db.getAll('peers');
    
    return peers
      .filter((peer: PeerInfo) => {
        // Skip peers we've dialed recently (within backoff period)
        if (peer.lastDialed && peer.lastDialed + peer.dialBackoff > now) {
          return false;
        }
        return true;
      })
      .sort((a: PeerInfo, b: PeerInfo) => {
        // Sort by score (descending), then by lastSeen (descending)
        if (a.score !== b.score) return b.score - a.score;
        return (b.lastSeen || 0) - (a.lastSeen || 0);
      })
      .slice(0, limit);
  }

  async garbageCollect(olderThanMs: number): Promise<void> {
    const cutoff = Date.now() - olderThanMs;
    const peers = await this.db.getAll('peers');
    
    for (const peer of peers) {
      if (peer.lastSeen < cutoff) {
        await this.delete(peer.id);
      }
    }
  }

  /**
   * Get the current score for a peer
   * @param peerId The peer ID to get the score for
   * @returns The peer's score, or 0 if the peer is not found
   */
  async getPeerScore(peerId: PeerId | string): Promise<number> {
    const peer = await this.get(peerId);
    return peer?.score || 0;
  }

  /**
   * Record a successful connection to a peer
   * @param peerId The peer ID that was successfully connected to
   */
  async recordConnectionSuccess(peerId: PeerId | string): Promise<void> {
    const now = Date.now();
    const peer = await this.get(peerId);
    if (!peer) return;

    const successes = (peer.connectionSuccesses || 0) + 1;
    const newScore = Math.min(100, (peer.score || 0) + this.CONNECTION_SUCCESS_REWARD);

    await this.save(peerId, {
      lastConnectionSuccess: now,
      lastConnectionAttempt: now,
      connectionSuccesses: successes,
      score: newScore,
      lastSeen: now,
    });
  }

  /**
   * Record a failed connection attempt to a peer
   * @param peerId The peer ID that failed to connect
   * @returns The updated peer score
   */
  async recordConnectionFailure(peerId: PeerId | string): Promise<number> {
    const now = Date.now();
    const peer = await this.get(peerId);
    if (!peer) return 0;

    const failures = (peer.connectionFailures || 0) + 1;
    const newScore = Math.max(-100, (peer.score || 0) - this.CONNECTION_FAILURE_PENALTY);

    await this.save(peerId, {
      lastConnectionFailure: now,
      lastConnectionAttempt: now,
      connectionFailures: failures,
      score: newScore,
    });

    return newScore;
  }

  /**
   * Get peers that are most suitable for maintaining connections with
   * @param limit Maximum number of peers to return
   * @returns Array of peers sorted by connection suitability
   */
  async getPeersForConnections(limit = 20): Promise<PeerInfo[]> {
    const peers = await this.db.getAll('peers');
    
    return peers
      .filter((peer: PeerInfo) => {
        // Filter out peers with very negative scores
        if (peer.score < -50) return false;
        return true;
      })
      .sort((a: PeerInfo, b: PeerInfo) => {
        // Sort by score (descending), then by connection success rate, then by recency
        if (a.score !== b.score) return b.score - a.score;
        
        const aSuccessRate = a.connectionSuccesses ? 
          a.connectionSuccesses / (a.connectionSuccesses + (a.connectionFailures || 0)) : 0;
        const bSuccessRate = b.connectionSuccesses ? 
          b.connectionSuccesses / (b.connectionSuccesses + (b.connectionFailures || 0)) : 0;
        
        if (aSuccessRate !== bSuccessRate) return bSuccessRate - aSuccessRate;
        return (b.lastSeen || 0) - (a.lastSeen || 0);
      })
      .slice(0, limit);
  }
}
