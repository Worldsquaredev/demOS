import { P2PService } from '@/lib/p2p/P2PService';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';

// Types
export interface User {
  id: string;
  name: string;
  color?: string;
}

export interface ActiveUser extends User {
  status: 'active' | 'idle' | 'offline';
  lastActive: number;
}

export interface SectionLock {
  sectionId: string;
  userId: string;
  userName: string;
  timestamp: number;
}

export interface ContentUpdate {
  sectionId: string;
  userId: string;
  content: string;
  timestamp: number;
}

export interface CursorPosition {
  sectionId: string;
  userId: string;
  userName: string;
  position: { line: number; ch: number } | null;
  timestamp: number;
}

type EventCallback<T> = (data: T) => void;
type EventType = 'users' | 'section_locks' | 'content_update' | 'cursor_position';

/**
 * P2P-based Real-Time Collaboration Service for Proposal Editing
 * 
 * This service uses the existing P2PService for peer-to-peer communication
 * and implements CRDT-based conflict resolution using Yjs.
 */
export class P2PCollaborationService {
  private static instances: Map<string, P2PCollaborationService> = new Map();
  
  private p2pService: P2PService;
  private proposalId: string;
  private currentUser: User;
  private isConnected: boolean = false;
  private isConnecting: boolean = false;
  
  // CRDT document
  private yDoc: Y.Doc;
  private persistence: IndexeddbPersistence;
  
  // Shared data structures
  private yUsers: Y.Map<ActiveUser>;
  private yLocks: Y.Map<SectionLock>;
  private yContent: Y.Map<ContentUpdate>;
  private yCursors: Y.Map<CursorPosition>;
  
  // Event listeners
  private eventListeners: Map<EventType, Set<EventCallback<any>>> = new Map();
  
  // Topic names for P2P communication
  private readonly usersTopic: string;
  private readonly locksTopic: string;
  private readonly contentTopic: string;
  private readonly cursorsTopic: string;
  
  // Heartbeat interval
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  
  private constructor(proposalId: string, currentUser: User) {
    this.proposalId = proposalId;
    this.currentUser = currentUser;
    
    // Initialize P2P service
    this.p2pService = P2PService.getInstance({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0']
    });
    
    // Create topic names based on proposalId
    this.usersTopic = `proposal/${proposalId}/users`;
    this.locksTopic = `proposal/${proposalId}/locks`;
    this.contentTopic = `proposal/${proposalId}/content`;
    this.cursorsTopic = `proposal/${proposalId}/cursors`;
    
    // Initialize CRDT document
    this.yDoc = new Y.Doc();
    
    // Set up persistence with IndexedDB
    this.persistence = new IndexeddbPersistence(`proposal-${proposalId}`, this.yDoc);
    
    // Initialize shared data structures
    this.yUsers = this.yDoc.getMap('users');
    this.yLocks = this.yDoc.getMap('locks');
    this.yContent = this.yDoc.getMap('content');
    this.yCursors = this.yDoc.getMap('cursors');
    
    // Set up CRDT change observers
    this.setupObservers();
  }
  
  /**
   * Get or create an instance of the collaboration service for a specific proposal
   */
  public static getInstance(proposalId: string, currentUser: User): P2PCollaborationService {
    const key = `${proposalId}-${currentUser.id}`;
    
    if (!P2PCollaborationService.instances.has(key)) {
      P2PCollaborationService.instances.set(key, new P2PCollaborationService(proposalId, currentUser));
    }
    
    return P2PCollaborationService.instances.get(key)!;
  }
  
  /**
   * Connect to the P2P network and start collaboration
   */
  public async connect(): Promise<boolean> {
    if (this.isConnected || this.isConnecting) {
      return this.isConnected;
    }
    
    this.isConnecting = true;
    
    try {
      // Start P2P service
      await this.p2pService.start();
      
      // Subscribe to topics
      await this.subscribeToTopics();
      
      // Set current user as active
      this.setUserActive();
      
      // Start heartbeat to maintain presence
      this.startHeartbeat();
      
      this.isConnected = true;
      this.isConnecting = false;
      
      return true;
    } catch (error) {
      console.error('Failed to connect to P2P network:', error);
      this.isConnecting = false;
      return false;
    }
  }
  
  /**
   * Disconnect from the P2P network
   */
  public disconnect(): void {
    if (!this.isConnected) return;
    
    // Stop heartbeat
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    
    // Set user as offline
    this.setUserOffline();
    
    // Disconnect from P2P network
    this.p2pService.stop().catch(console.error);
    
    this.isConnected = false;
  }
  
  /**
   * Get connection status
   */
  public getConnectionStatus(): { isConnected: boolean; isConnecting: boolean } {
    return {
      isConnected: this.isConnected,
      isConnecting: this.isConnecting
    };
  }
  
  /**
   * Register an event listener
   */
  public on<T>(event: EventType, callback: EventCallback<T>): () => void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    
    this.eventListeners.get(event)!.add(callback);
    
    return () => {
      const listeners = this.eventListeners.get(event);
      if (listeners) {
        listeners.delete(callback);
      }
    };
  }
  
  /**
   * Emit an event to all registered listeners
   */
  private emit<T>(event: EventType, data: T): void {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.forEach(callback => callback(data));
    }
  }
  
  /**
   * Set up observers for CRDT data changes
   */
  private setupObservers(): void {
    // Observe users map
    this.yUsers.observe(event => {
      const activeUsers = Array.from(this.yUsers.values());
      this.emit('users', activeUsers);
    });
    
    // Observe locks map
    this.yLocks.observe(event => {
      const sectionLocks = Array.from(this.yLocks.values());
      this.emit('section_locks', sectionLocks);
    });
    
    // Observe content map
    this.yContent.observe(event => {
      event.changes.keys.forEach((change, key) => {
        if (change.action === 'update' || change.action === 'add') {
          const update = this.yContent.get(key);
          if (update) {
            this.emit('content_update', update);
          }
        }
      });
    });
    
    // Observe cursors map
    this.yCursors.observe(event => {
      event.changes.keys.forEach((change, key) => {
        if (change.action === 'update' || change.action === 'add') {
          const position = this.yCursors.get(key);
          if (position) {
            this.emit('cursor_position', position);
          }
        }
      });
    });
  }
  
  /**
   * Subscribe to P2P topics for collaboration
   */
  private async subscribeToTopics(): Promise<void> {
    // Subscribe to users topic
    await this.p2pService.subscribe(this.usersTopic, data => {
      try {
        const user = JSON.parse(new TextDecoder().decode(data)) as ActiveUser;
        this.updateUserStatus(user);
      } catch (error) {
        console.error('Error parsing user data:', error);
      }
    });
    
    // Subscribe to locks topic
    await this.p2pService.subscribe(this.locksTopic, data => {
      try {
        const lock = JSON.parse(new TextDecoder().decode(data)) as SectionLock;
        this.updateSectionLock(lock);
      } catch (error) {
        console.error('Error parsing lock data:', error);
      }
    });
    
    // Subscribe to content topic
    await this.p2pService.subscribe(this.contentTopic, data => {
      try {
        const update = JSON.parse(new TextDecoder().decode(data)) as ContentUpdate;
        this.updateContent(update.sectionId, update.content, update.userId);
      } catch (error) {
        console.error('Error parsing content data:', error);
      }
    });
    
    // Subscribe to cursors topic
    await this.p2pService.subscribe(this.cursorsTopic, data => {
      try {
        const position = JSON.parse(new TextDecoder().decode(data)) as CursorPosition;
        this.updateCursorPosition(position.sectionId, position.position, position.userId, position.userName);
      } catch (error) {
        console.error('Error parsing cursor data:', error);
      }
    });
  }
  
  /**
   * Start heartbeat to maintain presence
   */
  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      this.setUserActive();
    }, 30000); // Send heartbeat every 30 seconds
  }
  
  /**
   * Set current user as active
   */
  private setUserActive(): void {
    const user: ActiveUser = {
      ...this.currentUser,
      status: 'active',
      lastActive: Date.now()
    };
    
    // Update local CRDT
    this.yUsers.set(this.currentUser.id, user);
    
    // Broadcast to peers
    this.publishUserStatus(user);
  }
  
  /**
   * Set current user as offline
   */
  private setUserOffline(): void {
    const user: ActiveUser = {
      ...this.currentUser,
      status: 'offline',
      lastActive: Date.now()
    };
    
    // Update local CRDT
    this.yUsers.set(this.currentUser.id, user);
    
    // Broadcast to peers
    this.publishUserStatus(user);
  }
  
  /**
   * Publish user status to peers
   */
  private publishUserStatus(user: ActiveUser): void {
    if (!this.isConnected) return;
    
    try {
      const data = new TextEncoder().encode(JSON.stringify(user));
      this.p2pService.publish(this.usersTopic, data).catch(console.error);
    } catch (error) {
      console.error('Error publishing user status:', error);
    }
  }
  
  /**
   * Update user status in CRDT
   */
  private updateUserStatus(user: ActiveUser): void {
    // Skip if it's the current user
    if (user.id === this.currentUser.id) return;
    
    // Update in CRDT
    this.yUsers.set(user.id, user);
  }
  
  /**
   * Get all active users
   */
  public getActiveUsers(): ActiveUser[] {
    return Array.from(this.yUsers.values()).filter(user => 
      user.status !== 'offline' || 
      (Date.now() - user.lastActive) < 60000 // Consider offline users active for 1 minute
    );
  }
  
  /**
   * Lock a section for editing
   */
  public async lockSection(sectionId: string): Promise<boolean> {
    if (!this.isConnected) return false;
    
    // Check if section is already locked
    const existingLock = this.yLocks.get(sectionId);
    if (existingLock && existingLock.userId !== this.currentUser.id) {
      // Section is locked by another user
      return false;
    }
    
    // Create lock
    const lock: SectionLock = {
      sectionId,
      userId: this.currentUser.id,
      userName: this.currentUser.name,
      timestamp: Date.now()
    };
    
    // Update in CRDT
    this.yLocks.set(sectionId, lock);
    
    // Broadcast to peers
    try {
      const data = new TextEncoder().encode(JSON.stringify(lock));
      await this.p2pService.publish(this.locksTopic, data);
      return true;
    } catch (error) {
      console.error('Error publishing section lock:', error);
      return false;
    }
  }
  
  /**
   * Unlock a section
   */
  public async unlockSection(sectionId: string): Promise<boolean> {
    if (!this.isConnected) return false;
    
    // Check if section is locked by current user
    const existingLock = this.yLocks.get(sectionId);
    if (!existingLock || existingLock.userId !== this.currentUser.id) {
      // Section is not locked by current user
      return false;
    }
    
    // Remove lock from CRDT
    this.yLocks.delete(sectionId);
    
    // Broadcast empty lock to indicate unlock
    const unlock: SectionLock = {
      sectionId,
      userId: '',
      userName: '',
      timestamp: Date.now()
    };
    
    try {
      const data = new TextEncoder().encode(JSON.stringify(unlock));
      await this.p2pService.publish(this.locksTopic, data);
      return true;
    } catch (error) {
      console.error('Error publishing section unlock:', error);
      return false;
    }
  }
  
  /**
   * Update section lock in CRDT
   */
  private updateSectionLock(lock: SectionLock): void {
    if (lock.userId === '') {
      // Empty user ID means unlock
      this.yLocks.delete(lock.sectionId);
    } else {
      this.yLocks.set(lock.sectionId, lock);
    }
  }
  
  /**
   * Check if a section is locked
   */
  public isSectionLocked(sectionId: string): SectionLock | null {
    const lock = this.yLocks.get(sectionId);
    return lock || null;
  }
  
  /**
   * Check if current user can edit a section
   */
  public canEditSection(sectionId: string): boolean {
    const lock = this.yLocks.get(sectionId);
    
    if (!lock) {
      // No lock, anyone can edit
      return true;
    }
    
    // Can edit if locked by current user
    return lock.userId === this.currentUser.id;
  }
  
  /**
   * Get all section locks
   */
  public getSectionLocks(): SectionLock[] {
    return Array.from(this.yLocks.values());
  }
  
  /**
   * Update content of a section
   */
  public updateContent(sectionId: string, content: string, userId: string = this.currentUser.id): void {
    if (!this.isConnected && userId === this.currentUser.id) return;
    
    // Create content update
    const update: ContentUpdate = {
      sectionId,
      userId,
      content,
      timestamp: Date.now()
    };
    
    // Update in CRDT
    const key = `${sectionId}-${userId}`;
    this.yContent.set(key, update);
    
    // Broadcast to peers if it's from current user
    if (userId === this.currentUser.id) {
      try {
        const data = new TextEncoder().encode(JSON.stringify(update));
        this.p2pService.publish(this.contentTopic, data).catch(console.error);
      } catch (error) {
        console.error('Error publishing content update:', error);
      }
    }
  }
  
  /**
   * Get all content updates
   */
  public getContentUpdates(): Map<string, ContentUpdate> {
    const updates = new Map<string, ContentUpdate>();
    
    this.yContent.forEach((update, key) => {
      updates.set(update.sectionId, update);
    });
    
    return updates;
  }
  
  /**
   * Update cursor position
   */
  public updateCursorPosition(
    sectionId: string, 
    position: { line: number; ch: number } | null,
    userId: string = this.currentUser.id,
    userName: string = this.currentUser.name
  ): void {
    if (!this.isConnected && userId === this.currentUser.id) return;
    
    // Create cursor position update
    const cursorPosition: CursorPosition = {
      sectionId,
      userId,
      userName,
      position,
      timestamp: Date.now()
    };
    
    // Update in CRDT
    const key = `${sectionId}-${userId}`;
    this.yCursors.set(key, cursorPosition);
    
    // Broadcast to peers if it's from current user
    if (userId === this.currentUser.id) {
      try {
        const data = new TextEncoder().encode(JSON.stringify(cursorPosition));
        this.p2pService.publish(this.cursorsTopic, data).catch(console.error);
      } catch (error) {
        console.error('Error publishing cursor position:', error);
      }
    }
  }
  
  /**
   * Get all cursor positions
   */
  public getCursorPositions(): Map<string, CursorPosition> {
    const positions = new Map<string, CursorPosition>();
    
    this.yCursors.forEach((position, key) => {
      // Filter out old cursor positions (older than 1 minute)
      if (Date.now() - position.timestamp < 60000) {
        positions.set(key, position);
      }
    });
    
    return positions;
  }
}
