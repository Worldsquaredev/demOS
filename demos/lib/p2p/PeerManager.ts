import type { Libp2p } from 'libp2p';
import type { PeerId } from '@libp2p/interface/peer-id';
import type { Multiaddr } from '@multiformats/multiaddr';
import type { Connection } from '@libp2p/interface/connection';
import type { PeerInfo } from '@libp2p/interface/peer-info';
import type { Peer, PeerScore } from './PeerManagerV2';

// Re-export types from PeerManagerV2
export * from './PeerManagerV2';

// For backward compatibility
export { PeerManagerV2 as PeerManager } from './PeerManagerV2';

/**
 * @deprecated Use PeerManagerV2 instead
 */
export class LegacyPeerManager {
  private peerScores: Map<string, PeerScore> = new Map();
  private peers: Map<string, Peer> = new Map();
  private readonly SCORE_DECAY = 0.95; // Score decays 5% per hour
  private readonly MAX_SCORE = 1000;
  private readonly MIN_SCORE = -1000;
  private readonly PRUNE_INTERVAL = 5 * 60 * 1000; // 5 minutes
  private pruneInterval?: NodeJS.Timeout;
  private isRunning = false;

  constructor(private libp2p: Libp2p) {
    this.setupEventListeners();
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.pruneInterval = setInterval(() => this.prunePeers(), this.PRUNE_INTERVAL);
  }

  public stop(): void {
    if (!this.isRunning) return;
    this.isRunning = false;
    if (this.pruneInterval) {
      clearInterval(this.pruneInterval);
      this.pruneInterval = undefined;
    }
  }

  private setupEventListeners(): void {
    // Type assertion for libp2p with connectionManager
    const libp2pWithCm = this.libp2p as any;
    
    if (libp2pWithCm.connectionManager) {
      libp2pWithCm.connectionManager.addEventListener('peer:connect', (evt: CustomEvent) => {
        const connection = evt.detail as Connection;
        this.handlePeerConnect(connection.remotePeer);
      });

      libp2pWithCm.connectionManager.addEventListener('peer:disconnect', (evt: CustomEvent) => {
        const connection = evt.detail as Connection;
        this.handlePeerDisconnect(connection.remotePeer);
      });
    } else {
      console.warn('connectionManager not available on libp2p instance');
    }
  }

  private handlePeerConnect(peerId: PeerId): void {
    const peerIdStr = peerId.toString();
    let peer = this.peers.get(peerIdStr);
    
    if (!peer) {
      peer = {
        id: peerId,
        lastSeen: Date.now(),
        connected: true,
        successfulExchanges: 0,
        failedExchanges: 0
      };
      this.peers.set(peerIdStr, peer);
    } else {
      peer.connected = true;
      peer.lastSeen = Date.now();
    }
    
    // Update score on successful connection
    this.adjustPeerScore(peerId, 10);
  }

  private handlePeerDisconnect(peerId: PeerId): void {
    const peerIdStr = peerId.toString();
    const peer = this.peers.get(peerIdStr);
    
    if (peer) {
      peer.connected = false;
      // Small penalty for disconnection
      this.adjustPeerScore(peerId, -5);
    }
  }

  private adjustPeerScore(peerId: PeerId, delta: number): void {
    const peerIdStr = peerId.toString();
    const currentScore = this.peerScores.get(peerIdStr) || { 
      peerId,
      score: 0,
      lastUpdated: Date.now(),
      successfulExchanges: 0,
      failedExchanges: 0,
      connectionCount: 0
    };
    
    const newScore = Math.max(
      this.MIN_SCORE, 
      Math.min(this.MAX_SCORE, currentScore.score + delta)
    );
    
    this.peerScores.set(peerIdStr, {
      ...currentScore,
      score: newScore,
      lastUpdated: Date.now()
    });
  }

  private prunePeers(): void {
    const now = Date.now();
    const oneHourAgo = now - (60 * 60 * 1000);
    
    // Apply score decay (5% per hour)
    for (const [peerId, score] of this.peerScores.entries()) {
      if (score.lastUpdated < oneHourAgo) {
        const decayedScore = Math.floor(score.score * this.SCORE_DECAY);
        this.peerScores.set(peerId, {
          ...score,
          score: decayedScore,
          lastUpdated: now
        });
      }
    }
    
    // Remove peers with very low scores
    for (const [peerId, score] of this.peerScores.entries()) {
      if (score.score < (this.MIN_SCORE * 0.8)) {
        this.peerScores.delete(peerId);
        this.peers.delete(peerId);
      }
    }
  }

  public getPeers(): Peer[] {
    return Array.from(this.peers.values());
  }

  public getPeerScores(): Map<string, PeerScore> {
    return new Map(this.peerScores);
  }

  public getPeerCount(): number {
    return this.peers.size;
  }

  public getConnectedPeerCount(): number {
    return Array.from(this.peers.values()).filter(p => p.connected).length;
  }

  public async pruneConnections(): Promise<void> {
    const libp2pWithCm = this.libp2p as any;
    if (!libp2pWithCm.connectionManager) return;

    const connections = this.libp2p.getConnections();
    const peerScores = Array.from(this.peerScores.entries());
    
    // Close connections to low-scoring peers if we're over the limit
    if (connections.length > libp2pWithCm.connectionManager.getMaxConnections() * 0.9) {
      peerScores
        .sort((a, b) => a[1].score - b[1].score) // Sort by score ascending
        .slice(0, Math.max(0, connections.length - libp2pWithCm.connectionManager.getMaxConnections()))
        .forEach(async ([peerIdStr]) => {
          const peerId = this.peerScores.get(peerIdStr)?.peerId;
          if (peerId) {
            await this.libp2p.hangUp(peerId);
          }
        });
    }
  }

  public async reportSuccess(peerId: PeerId): Promise<void> {
    this.updatePeerScore(peerId, {
      successfulExchanges: (this.getPeerScore(peerId)?.successfulExchanges || 0) + 1,
      score: (this.getPeerScore(peerId)?.score || 0) + 10
    });
  }

  public async reportFailure(peerId: PeerId): Promise<void> {
    this.updatePeerScore(peerId, {
      failedExchanges: (this.getPeerScore(peerId)?.failedExchanges || 0) + 1,
      score: (this.getPeerScore(peerId)?.score || 0) - 50
    });
  }

  private getPeerScore(peerId: PeerId): PeerScore | undefined {
    return this.peerScores.get(peerId.toString());
  }

  private updatePeerScore(peerId: PeerId, updates: Partial<PeerScore>): void {
    const peerIdStr = peerId.toString();
    const currentScore = this.peerScores.get(peerIdStr) || {
      peerId,
      score: 0,
      lastUpdated: Date.now(),
      successfulExchanges: 0,
      failedExchanges: 0,
      connectionCount: 0
    };
    
    this.peerScores.set(peerIdStr, { ...currentScore, ...updates });
  }

  public getBestPeers(count: number = 10): PeerId[] {
    return Array.from(this.peerScores.entries())
      .sort((a, b) => b[1].score - a[1].score)
      .slice(0, count)
      .map(([_, score]) => score.peerId);
  }
}
