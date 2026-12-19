import { io, Socket } from 'socket.io-client';

// Types
export interface User {
  id: string;
  name: string | null;
  image: string | null;
  email: string | null;
}

export interface ActiveUser {
  id: string;
  name: string | null;
  image: string | null;
  status: 'online' | 'idle' | 'away';
  focusedSectionId: string | null;
  lastActive: string;
}

export interface SectionLock {
  sectionId: string;
  userId: string;
  userName: string | null;
  userImage: string | null;
  lockedAt: string;
}

export interface ContentUpdate {
  sectionId: string;
  userId: string;
  userName: string | null;
  content: string;
  timestamp: string;
}

export interface CursorPosition {
  userId: string;
  userName: string | null;
  sectionId: string;
  position: { line: number; ch: number } | null;
  timestamp: string;
}

export class RealTimeCollaborationService {
  private socket: Socket | null = null;
  private proposalId: string;
  private user: User;
  private activeUsers: ActiveUser[] = [];
  private sectionLocks: SectionLock[] = [];
  private contentUpdates: Map<string, ContentUpdate> = new Map();
  private cursorPositions: Map<string, CursorPosition> = new Map();
  private isConnected: boolean = false;
  private isConnecting: boolean = false;
  private idleTimeout: ReturnType<typeof setTimeout> | null = null;
  private heartbeatInterval: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private listeners: Map<string, Set<(data: any) => void>> = new Map();

  constructor(proposalId: string, user: User) {
    this.proposalId = proposalId;
    this.user = user;
  }

  // Connect to the WebSocket server
  async connect(): Promise<boolean> {
    if (this.isConnected) return true;
    if (this.isConnecting) return false;

    this.isConnecting = true;

    try {
      // Get WebSocket URL from environment variable or use default
      const wsUrl = process.env.NEXT_PUBLIC_WEBSOCKET_URL || 'http://localhost:3001';
      
      this.socket = io(wsUrl, {
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
        timeout: 10000,
        query: {
          proposalId: this.proposalId,
          userId: this.user.id,
          userName: this.user.name || 'Anonymous',
          userImage: this.user.image || '',
        },
      });

      return new Promise((resolve, reject) => {
        if (!this.socket) {
          this.isConnecting = false;
          reject(new Error('Socket not initialized'));
          return;
        }

        // Handle connection events
        this.socket.on('connect', () => {
          console.log('Connected to collaboration server');
          this.isConnected = true;
          this.isConnecting = false;
          this.startHeartbeat();
          this.startIdleDetection();
          this.emit('event', { type: 'user_joined', userId: this.user.id });
          resolve(true);
        });

        this.socket.on('connect_error', (error) => {
          console.error('Connection error:', error);
          this.isConnecting = false;
          reject(error);
        });

        this.socket.on('disconnect', () => {
          console.log('Disconnected from collaboration server');
          this.isConnected = false;
          this.clearIntervals();
          this.scheduleReconnect();
        });

        // Handle collaboration events
        this.socket.on('users', (users: ActiveUser[]) => {
          this.activeUsers = users;
          this.notifyListeners('users', users);
        });

        this.socket.on('section_locks', (locks: SectionLock[]) => {
          this.sectionLocks = locks;
          this.notifyListeners('section_locks', locks);
        });

        this.socket.on('content_update', (update: ContentUpdate) => {
          this.contentUpdates.set(update.sectionId, update);
          this.notifyListeners('content_update', update);
        });

        this.socket.on('cursor_position', (position: CursorPosition) => {
          const key = `${position.userId}-${position.sectionId}`;
          this.cursorPositions.set(key, position);
          this.notifyListeners('cursor_position', position);
        });

        // Connect with timeout
        setTimeout(() => {
          if (!this.isConnected) {
            this.isConnecting = false;
            reject(new Error('Connection timeout'));
          }
        }, 10000);
      });
    } catch (error) {
      this.isConnecting = false;
      console.error('Failed to connect:', error);
      return false;
    }
  }

  // Disconnect from the WebSocket server
  disconnect(): void {
    this.clearIntervals();
    
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    
    this.isConnected = false;
    this.isConnecting = false;
    this.activeUsers = [];
    this.sectionLocks = [];
    this.contentUpdates.clear();
    this.cursorPositions.clear();
  }

  // Send a heartbeat to keep the connection alive
  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      this.emit('heartbeat', { userId: this.user.id });
    }, 30000); // 30 seconds
  }

  // Start idle detection
  private startIdleDetection(): void {
    // Reset idle timer on user activity
    const resetIdleTimer = () => {
      if (this.idleTimeout) {
        clearTimeout(this.idleTimeout);
      }
      
      // Update user status to online
      this.emit('status', { status: 'online' });
      
      // Set idle timeout (5 minutes)
      this.idleTimeout = setTimeout(() => {
        this.emit('status', { status: 'idle' });
        
        // Set away timeout (additional 10 minutes)
        setTimeout(() => {
          this.emit('status', { status: 'away' });
        }, 10 * 60 * 1000);
      }, 5 * 60 * 1000);
    };
    
    // Add event listeners for user activity
    if (typeof window !== 'undefined') {
      ['mousedown', 'keydown', 'touchstart', 'scroll'].forEach(event => {
        window.addEventListener(event, resetIdleTimer, true);
      });
      
      // Initial reset
      resetIdleTimer();
    }
  }

  // Schedule a reconnection attempt
  private scheduleReconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
    }
    
    this.reconnectTimeout = setTimeout(async () => {
      if (!this.isConnected && !this.isConnecting) {
        try {
          await this.connect();
        } catch (error) {
          console.error('Reconnection failed:', error);
          this.scheduleReconnect();
        }
      }
    }, 5000); // Try to reconnect after 5 seconds
  }

  // Clear all intervals and timeouts
  private clearIntervals(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    
    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
      this.idleTimeout = null;
    }
    
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  // Emit an event to the server
  private emit(event: string, data: any): void {
    if (this.socket && this.isConnected) {
      this.socket.emit(event, {
        ...data,
        proposalId: this.proposalId,
      });
    }
  }

  // Add event listener
  on(event: string, callback: (data: any) => void): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    
    this.listeners.get(event)!.add(callback);
    
    // Return unsubscribe function
    return () => {
      const eventListeners = this.listeners.get(event);
      if (eventListeners) {
        eventListeners.delete(callback);
      }
    };
  }

  // Notify all listeners of an event
  private notifyListeners(event: string, data: any): void {
    const eventListeners = this.listeners.get(event);
    if (eventListeners) {
      eventListeners.forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`Error in ${event} listener:`, error);
        }
      });
    }
  }

  // Update content for a section
  updateContent(sectionId: string, content: string): void {
    if (!this.isConnected || !this.user) return;
    
    const update: ContentUpdate = {
      sectionId,
      userId: this.user.id,
      userName: this.user.name,
      content,
      timestamp: new Date().toISOString(),
    };
    
    this.emit('content_update', update);
    this.contentUpdates.set(sectionId, update);
  }

  // Update cursor position
  updateCursorPosition(sectionId: string, position: { line: number; ch: number } | null): void {
    if (!this.isConnected || !this.user) return;
    
    const cursorPosition: CursorPosition = {
      userId: this.user.id,
      userName: this.user.name,
      sectionId,
      position,
      timestamp: new Date().toISOString(),
    };

    this.emit('cursor_position', cursorPosition);
    
    // Update focused section
    if (position) {
      this.emit('focus_section', { sectionId });
    }
  }

  // Lock a section for editing
  async lockSection(sectionId: string): Promise<boolean> {
    if (!this.isConnected || !this.user) return false;
    
    // Check if section is already locked
    const existingLock = this.sectionLocks.find(lock => lock.sectionId === sectionId);
    if (existingLock) {
      // If locked by another user, cannot lock
      if (existingLock.userId !== this.user.id) {
        return false;
      }
      // If already locked by current user, no need to lock again
      return true;
    }
    
    const lock: SectionLock = {
      sectionId,
      userId: this.user.id,
      userName: this.user.name,
      userImage: this.user.image,
      lockedAt: new Date().toISOString(),
    };
    
    this.emit('lock_section', lock);
    
    // Optimistically add the lock
    this.sectionLocks.push(lock);
    this.notifyListeners('section_locks', this.sectionLocks);
    
    return true;
  }

  // Unlock a section
  async unlockSection(sectionId: string): Promise<boolean> {
    if (!this.isConnected || !this.user) return false;
    
    // Check if section is locked by current user
    const existingLock = this.sectionLocks.find(lock => 
      lock.sectionId === sectionId && lock.userId === this.user.id
    );
    
    if (!existingLock) {
      return false;
    }
    
    this.emit('unlock_section', { sectionId });
    
    // Optimistically remove the lock
    this.sectionLocks = this.sectionLocks.filter(lock => 
      !(lock.sectionId === sectionId && lock.userId === this.user.id)
    );
    this.notifyListeners('section_locks', this.sectionLocks);
    
    return true;
  }

  // Check if a section is locked
  isSectionLocked(sectionId: string): SectionLock | null {
    return this.sectionLocks.find(lock => lock.sectionId === sectionId) || null;
  }

  // Check if current user can edit a section
  canEditSection(sectionId: string): boolean {
    const lock = this.isSectionLocked(sectionId);
    if (!lock) return true;
    return lock.userId === this.user.id;
  }

  // Get all active users
  getActiveUsers(): ActiveUser[] {
    return this.activeUsers;
  }

  // Get all section locks
  getSectionLocks(): SectionLock[] {
    return this.sectionLocks;
  }

  // Get all content updates
  getContentUpdates(): Map<string, ContentUpdate> {
    return this.contentUpdates;
  }

  // Get all cursor positions
  getCursorPositions(): Map<string, CursorPosition> {
    return this.cursorPositions;
  }

  // Check if connected to the server
  getConnectionStatus(): { isConnected: boolean; isConnecting: boolean } {
    return {
      isConnected: this.isConnected,
      isConnecting: this.isConnecting,
    };
  }
}
