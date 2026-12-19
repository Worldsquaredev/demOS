import type { Libp2p } from 'libp2p';
import type { PeerId } from '@libp2p/interface/peer-id';
import type { PeerStore } from '@libp2p/interface/peer-store';
import type { Connection } from '@libp2p/interface/connection';
import type { Multiaddr } from '@multiformats/multiaddr';
import logger from '../utils/logger';
import * as fs from 'fs';
import * as path from 'path';

// Extend Libp2p interface to include peerStore
interface Libp2pWithPeerStore extends Libp2p {
  peerStore: PeerStore;
  dial(peerId: PeerId | string | Multiaddr | Uint8Array): Promise<Connection>;
}

// Extend Peer interface to include id property
export interface Peer {
  id: PeerId;
  lastSeen: number;
  connected: boolean;
  successfulExchanges: number;
  failedExchanges: number;
  metadata?: Record<string, unknown>;
}

// Types for peer management
export interface PeerScore {
  peerId: PeerId;
  score: number;
  lastUpdated: number;
  successfulExchanges: number;
  failedExchanges: number;
  connectionCount: number;
}

export interface PeerManagerOptions {
  maxPeers?: number;
  minPeers?: number;
  peerStorePath?: string;
  maxPeerScore?: number;
  minPeerScore?: number;
  scoreDecay?: number;
  pruneInterval?: number;
  backoffTime?: number;
  maxConnectionAttempts?: number;
}

export class PeerManagerV2 {
  private options: Required<Omit<PeerManagerOptions, 'peerStorePath'>> & { peerStorePath?: string };
  private peers: Map<string, Peer> = new Map();
  private peerScores: Map<string, PeerScore> = new Map();
  private connectionAttempts: Map<string, number> = new Map();
  private lastConnectionAttempt: Map<string, number> = new Map();
  private lastScoreUpdate: Map<string, number> = new Map();
  private pruneInterval?: ReturnType<typeof setInterval>;
  private isRunning = false;

  private readonly defaultOptions: Required<Omit<PeerManagerOptions, 'peerStorePath'>> & { peerStorePath?: string } = {
    maxPeers: 100,
    minPeers: 10,
    maxPeerScore: 1000,
    minPeerScore: -1000,
    scoreDecay: 0.95,
    pruneInterval: 30000, // 30 seconds
    backoffTime: 60000, // 1 minute
    maxConnectionAttempts: 5,
    peerStorePath: undefined
  };

  constructor(private libp2p: Libp2p, options: PeerManagerOptions = {}) {
    this.options = { ...this.defaultOptions, ...options };
    this.loadPeers().catch(err => {
      logger.error('Failed to load peers:', err);
    });
  }

  public async start(): Promise<void> {
    if (this.isRunning) return;
    
    this.isRunning = true;
    this.setupEventListeners();
    
    // Start pruning interval
    this.pruneInterval = setInterval(
      () => this.prunePeers(),
      this.options.pruneInterval
    );
    
    logger.info('PeerManagerV2 started');
  }

  public async stop(): Promise<void> {
    if (!this.isRunning) return;
    
    this.isRunning = false;
    
    if (this.pruneInterval) {
      clearInterval(this.pruneInterval);
      this.pruneInterval = undefined;
    }
    
    await this.savePeers();
    logger.info('PeerManagerV2 stopped');
  }

  public async connectToPeer(peerId: PeerId | string): Promise<boolean> {
    const peerIdStr = typeof peerId === 'string' ? peerId : peerId.toString();
    const peer = this.peers.get(peerIdStr);
    
    if (!peer) {
      logger.warn(`Cannot connect to unknown peer: ${peerIdStr}`);
      return false;
    }
    
    // Check if we've exceeded max connection attempts
    const attempts = this.connectionAttempts.get(peerIdStr) || 0;
    if (attempts >= this.options.maxConnectionAttempts) {
      const lastAttempt = this.lastConnectionAttempt.get(peerIdStr) || 0;
      const timeSinceLastAttempt = Date.now() - lastAttempt;
      
      if (timeSinceLastAttempt < this.options.backoffTime) {
        logger.debug(`Backing off from connecting to ${peerIdStr} (attempt ${attempts})`);
        return false;
      } else {
        // Reset attempts after backoff period
        this.connectionAttempts.set(peerIdStr, 0);
      }
    }
    
    try {
      await this.libp2p.dial(peerId);
      this.connectionAttempts.set(peerIdStr, 0); // Reset on success
      return true;
    } catch (error) {
      const newAttempts = attempts + 1;
      this.connectionAttempts.set(peerIdStr, newAttempts);
      this.lastConnectionAttempt.set(peerIdStr, Date.now());
      
      logger.warn(`Failed to connect to peer ${peerIdStr} (attempt ${newAttempts}): ${error}`);
      
      // Penalize peer on connection failure
      this.adjustPeerScore(peerIdStr, -10);
      
      return false;
    }
  }

  public handlePeerConnect(peerId: PeerId): void {
    const peerIdStr = peerId.toString();
    const score = this.peerScores.get(peerIdStr)?.score || 0;
    const hoursSinceLastUpdate = (Date.now() - (this.lastScoreUpdate.get(peerIdStr) || 0)) / 3600000;
    const decayedScore = score * Math.pow(1 - this.options.scoreDecay, hoursSinceLastUpdate);
    const currentScore = this.peerScores.get(peerIdStr);
    
    if (currentScore) {
      this.peerScores.set(peerIdStr, {
        ...currentScore,
        score: decayedScore,
        lastUpdated: Date.now()
      });
    }
    
    // Update last seen and connection status
    let peer = this.peers.get(peerIdStr);
    if (!peer) {
      peer = this.createNewPeer(peerId);
      this.peers.set(peerIdStr, peer);
    }
    peer.lastSeen = Date.now();
    peer.connected = true;
    
    // Reward peer for successful connection
    this.adjustPeerScore(peerIdStr, 5);
    
    logger.debug(`Peer connected: ${peerIdStr}`);
  }

  public handlePeerDisconnect(peerId: PeerId): void {
    const peerIdStr = peerId.toString();
    const peer = this.peers.get(peerIdStr);
    
    if (peer) {
      peer.connected = false;
      // Small penalty for disconnection
      this.adjustPeerScore(peerIdStr, -2);
      logger.debug(`Peer disconnected: ${peerIdStr}`);
    }
  }

  public handlePeerDiscovery(peerId: PeerId): void {
    const peerIdStr = peerId.toString();
    
    if (!this.peers.has(peerIdStr)) {
      this.peers.set(peerIdStr, this.createNewPeer(peerId));
      // Small reward for discovering a new peer
      this.adjustPeerScore(peerIdStr, 1);
      logger.debug(`Discovered new peer: ${peerIdStr}`);
    }
  }

  public adjustPeerScore(peerId: PeerId | string, delta: number): void {
    const peerIdStr = typeof peerId === 'string' ? peerId : peerId.toString();
    const currentScore = this.peerScores.get(peerIdStr)?.score || 0;
    const newScore = Math.max(this.options.minPeerScore, Math.min(this.options.maxPeerScore, currentScore + delta));
    
    this.peerScores.set(peerIdStr, {
      peerId,
      score: newScore,
      lastUpdated: Date.now(),
      successfulExchanges: this.peerScores.get(peerIdStr)?.successfulExchanges || 0,
      failedExchanges: this.peerScores.get(peerIdStr)?.failedExchanges || 0,
      connectionCount: this.peerScores.get(peerIdStr)?.connectionCount || 0
    });
    
    this.lastScoreUpdate.set(peerIdStr, Date.now());
    
    logger.debug(`Adjusted score for peer ${peerIdStr}: ${currentScore} -> ${newScore} (Δ${delta})`);
  }

  private createNewPeer(peerId: PeerId): Peer {
    return {
      id: peerId,
      lastSeen: Date.now(),
      connected: false,
      successfulExchanges: 0,
      failedExchanges: 0
    };
  }

  private async prunePeers(): Promise<void> {
    if (this.peers.size <= this.options.minPeers) {
      return;
    }
    
    logger.debug(`Pruning peers (current: ${this.peers.size}, min: ${this.options.minPeers}, max: ${this.options.maxPeers})`);
    
    // Sort peers by score (ascending) and last seen (descending)
    const peersToPrune = Array.from(this.peers.entries())
      .filter(([_, peer]) => !peer.connected) // Only consider disconnected peers
      .sort((a, b) => {
        const scoreA = this.peerScores.get(a[0])?.score || 0;
        const scoreB = this.peerScores.get(b[0])?.score || 0;
        
        if (scoreA !== scoreB) {
          return scoreA - scoreB; // Sort by score (ascending)
        }
        
        // If scores are equal, sort by last seen (descending)
        return b[1].lastSeen - a[1].lastSeen;
      })
      .slice(0, Math.max(0, this.peers.size - this.options.maxPeers));
    
    // Remove the lowest scoring peers
    for (const [peerIdStr] of peersToPrune) {
      this.peers.delete(peerIdStr);
      this.peerScores.delete(peerIdStr);
      this.connectionAttempts.delete(peerIdStr);
      this.lastConnectionAttempt.delete(peerIdStr);
      logger.debug(`Pruned peer: ${peerIdStr}`);
    }
    
    // Save pruned peers to disk
    await this.savePeers();
  }

  private setupEventListeners(): void {
    // Listen for peer:discovery events
    this.libp2p.addEventListener('peer:discovery', (evt: any) => {
      const peerId = evt.detail.id;
      this.handlePeerDiscovery(peerId);
    });
    
    // Type assertion for libp2p with connectionManager
    const libp2pWithCm = this.libp2p as any;
    
    // Listen for peer:connect events
    if (libp2pWithCm.connectionManager) {
      libp2pWithCm.connectionManager.addEventListener('peer:connect', (evt: any) => {
        const connection = evt.detail;
        this.handlePeerConnect(connection.remotePeer);
      });
      
      // Listen for peer:disconnect events
      libp2pWithCm.connectionManager.addEventListener('peer:disconnect', (evt: any) => {
        const connection = evt.detail;
        this.handlePeerDisconnect(connection.remotePeer);
      });
    } else {
      logger.warn('connectionManager not available on libp2p instance');
    }
  }

  private async loadPeers(): Promise<void> {
    if (!this.options.peerStorePath) return;
    
    try {
      if (fs.existsSync(this.options.peerStorePath)) {
        const data = JSON.parse(fs.readFileSync(this.options.peerStorePath, 'utf-8'));
        
        if (Array.isArray(data.peers)) {
          for (const peerData of data.peers) {
            try {
              const peerId = await this.libp2p.peerStore.get(peerData.id);
              const peer = this.createNewPeer(peerId);
              peer.lastSeen = peerData.lastSeen || 0;
              peer.connected = false; // Reset connection state on load
              
              if (peerData.successfulExchanges) {
                peer.successfulExchanges = peerData.successfulExchanges;
              }
              if (peerData.failedExchanges) {
                peer.failedExchanges = peerData.failedExchanges;
              }
              
              this.peers.set(peerId.toString(), peer);
              
              if (peerData.score) {
                this.peerScores.set(peerId.toString(), peerData.score);
              }
            } catch (error) {
              logger.warn(`Failed to load peer ${peerData.id}: ${error}`);
            }
          }
          
          logger.info(`Loaded ${this.peers.size} peers from ${this.options.peerStorePath}`);
        }
      }
    } catch (error) {
      logger.error(`Failed to load peers: ${error}`);
    }
  }

  private async savePeers(): Promise<void> {
    if (!this.options.peerStorePath) return;
    
    try {
      const peersData = Array.from(this.peers.entries()).map(([id, peer]) => ({
        id,
        lastSeen: peer.lastSeen,
        successfulExchanges: peer.successfulExchanges,
        failedExchanges: peer.failedExchanges,
        score: this.peerScores.get(id)?.score || 0
      }));
      
      // Ensure directory exists
      const dir = path.dirname(this.options.peerStorePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      
      // Write to file atomically
      const tempPath = `${this.options.peerStorePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify({ peers: peersData }, null, 2));
      
      // Rename is atomic on POSIX systems
      if (fs.existsSync(this.options.peerStorePath)) {
        fs.unlinkSync(this.options.peerStorePath);
      }
      fs.renameSync(tempPath, this.options.peerStorePath);
      
      logger.debug(`Saved ${peersData.length} peers to ${this.options.peerStorePath}`);
    } catch (error) {
      logger.error(`Failed to save peers: ${error}`);
    }
  }

  // Public API
  public getPeer(peerId: PeerId | string): Peer | undefined {
    const peerIdStr = typeof peerId === 'string' ? peerId : peerId.toString();
    return this.peers.get(peerIdStr);
  }
  
  public getPeerScore(peerId: PeerId | string): number {
    const peerIdStr = typeof peerId === 'string' ? peerId : peerId.toString();
    return this.peerScores.get(peerIdStr)?.score || 0;
  }
  
  public getConnectedPeers(): Peer[] {
    return Array.from(this.peers.values()).filter(peer => peer.connected);
  }
  
  public getPeers(): Peer[] {
    return Array.from(this.peers.values());
  }
  
  public getPeerCount(): number {
    return this.peers.size;
  }
  
  public getConnectedPeerCount(): number {
    return this.getConnectedPeers().length;
  }
  
  public getAveragePeerScore(): number {
    const scores = Array.from(this.peerScores.values()).map(s => s.score);
    return scores.length > 0 ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0;
  }
  
  public getPeersByScore(limit = 10): { peer: Peer; score: number }[] {
    return Array.from(this.peers.entries())
      .map(([peerId, peer]) => {
        const score = this.peerScores.get(peerId)?.score || 0;
        return {
          peer,
          score
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

export default PeerManagerV2;
