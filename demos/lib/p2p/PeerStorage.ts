import type { PeerId } from '@libp2p/interface/peer-id';
import { peerIdFromString } from '@libp2p/peer-id';
import { peerIdFromString } from '@libp2p/peer-id'

export interface StoredPeer {
  id: string
  lastSeen: number
  lastDialed: number | null
  connectionCount: number
  metadata?: Record<string, any>
}

export class PeerStorage {
  private readonly storageKey: string
  private peers: Map<string, StoredPeer>;
  private isInitialized = false;

  constructor(storageKey = 'demos-p2p-peers') {
    this.storageKey = storageKey
    this.peers = new Map()
  }

  async init(): Promise<void> {
    if (this.isInitialized) return
    
    try {
      const stored = localStorage.getItem(this.storageKey)
      if (stored) {
        const parsed = JSON.parse(stored) as Record<string, StoredPeer>
        this.peers = new Map(Object.entries(parsed))
      }
      this.isInitialized = true
    } catch (error) {
      console.error('Failed to initialize peer storage:', error)
      // Start with empty storage if loading fails
      this.peers = new Map()
      this.isInitialized = true
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.isInitialized) {
      await this.init()
    }
  }

  async save(): Promise<void> {
    await this.ensureInitialized()
    const peersObj = Object.fromEntries(this.peers.entries())
    localStorage.setItem(this.storageKey, JSON.stringify(peersObj))
  }

  async addOrUpdatePeer(peerId: PeerId | string, metadata: Partial<Omit<StoredPeer, 'id'>> = {}): Promise<void> {
    await this.ensureInitialized()
    
    const peerIdStr = typeof peerId === 'string' ? peerId : peerId.toString()
    const now = Date.now()
    
    const existing = this.peers.get(peerIdStr) || {
      id: peerIdStr,
      lastSeen: 0,
      lastDialed: null,
      connectionCount: 0,
      metadata: {}
    }

    this.peers.set(peerIdStr, {
      ...existing,
      ...metadata,
      lastSeen: metadata.lastSeen || now,
      id: peerIdStr,
      connectionCount: existing.connectionCount + (metadata.connectionCount || 0)
    })

    await this.save()
  }

  async updatePeerLastSeen(peerId: PeerId | string): Promise<void> {
    await this.addOrUpdatePeer(peerId, { lastSeen: Date.now() })
  }

  async updatePeerLastDialed(peerId: PeerId | string): Promise<void> {
    await this.addOrUpdatePeer(peerId, { lastDialed: Date.now() })
  }

  async incrementPeerConnectionCount(peerId: PeerId | string): Promise<void> {
    await this.addOrUpdatePeer(peerId, { connectionCount: 1 })
  }

  async getPeer(peerId: PeerId | string): Promise<StoredPeer | undefined> {
    await this.ensureInitialized()
    const peerIdStr = typeof peerId === 'string' ? peerId : peerId.toString()
    return this.peers.get(peerIdStr)
  }

  async getAllPeers(): Promise<StoredPeer[]> {
    await this.ensureInitialized()
    return Array.from(this.peers.values())
  }

  async getPeersSortedByLastSeen(limit?: number): Promise<StoredPeer[]> {
    const peers = await this.getAllPeers()
    const sorted = peers.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0))
    return limit ? sorted.slice(0, limit) : sorted
  }

  async removePeer(peerId: PeerId | string): Promise<boolean> {
    await this.ensureInitialized()
    const peerIdStr = typeof peerId === 'string' ? peerId : peerId.toString()
    const existed = this.peers.delete(peerIdStr)
    if (existed) {
      await this.save()
    }
    return existed
  }

  async clear(): Promise<void> {
    await this.ensureInitialized()
    this.peers.clear()
    await this.save()
  }

  async cleanupStalePeers(maxAgeMs: number): Promise<number> {
    await this.ensureInitialized()
    const now = Date.now()
    let removedCount = 0

    for (const [id, peer] of this.peers.entries()) {
      if (now - peer.lastSeen > maxAgeMs) {
        this.peers.delete(id)
        removedCount++
      }
    }

    if (removedCount > 0) {
      await this.save()
    }

    return removedCount
  }
}

// Singleton instance
export const peerStorage = new PeerStorage()
