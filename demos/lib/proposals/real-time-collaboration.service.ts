import { Socket, io } from 'socket.io-client';

export type User = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role?: 'admin' | 'editor' | 'viewer' | 'commenter' | 'owner';
};

export type ActiveUser = User & {
  connectionId: string;
  lastActive: string;
  status: 'online' | 'idle' | 'away';
  focusedSectionId: string | null;
  cursorPosition?: { line: number; ch: number } | null;
};

export type SectionLock = {
  sectionId: string;
  userId: string;
  userName: string | null;
  userImage: string | null;
  lockedAt: string;
  expiresAt: string; // Auto-release lock after inactivity
};

export type CollaborationUpdate = {
  type: 'presence' | 'content' | 'lock' | 'unlock' | 'cursor';
  userId: string;
  userName: string | null;
  sectionId?: string;
  content?: string;
  cursorPosition?: { line: number; ch: number } | null;
  timestamp: string;
};

export type CollaborationOptions = {
  reconnectionAttempts?: number;
  reconnectionDelay?: number;
  autoConnect?: boolean;
  debug?: boolean;
};

class RealTimeCollaborationService {
  private socket: Socket | null = null;
  private proposalId: string | null = null;
  private currentUser: User | null = null;
  private activeUsers: Map<string, ActiveUser> = new Map();
  private sectionLocks: Map<string, SectionLock> = new Map();
  private listeners: Map<string, Set<(data: any) => void>> = new Map();
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 2000;
  private debug = false;
  private connectionStatus: 'connected' | 'connecting' | 'disconnected' = 'disconnected';
  private lastActivityTimestamp: number = Date.now();
  private idleTimeout = 60000; // 1 minute
  private awayTimeout = 300000; // 5 minutes
  private idleCheckInterval: NodeJS.Timeout | null = null;
  private serverUrl: string = process.env.NEXT_PUBLIC_WEBSOCKET_URL || 'http://localhost:3001';

  constructor(options?: CollaborationOptions) {
    if (options) {
      this.maxReconnectAttempts = options.reconnectionAttempts || this.maxReconnectAttempts;
      this.reconnectDelay = options.reconnectionDelay || this.reconnectDelay;
      this.debug = options.debug || this.debug;
    }
    
    // Initialize idle check
    this.startIdleCheck();
  }

  private log(...args: any[]) {
    if (this.debug) {
      console.log('[RealTimeCollaboration]', ...args);
    }
  }

  private startIdleCheck() {
    if (this.idleCheckInterval) {
      clearInterval(this.idleCheckInterval);
    }

    this.idleCheckInterval = setInterval(() => {
      const now = Date.now();
      const timeSinceLastActivity = now - this.lastActivityTimestamp;
      
      if (this.connectionStatus === 'connected' && this.currentUser) {
        let status: 'online' | 'idle' | 'away' = 'online';
        
        if (timeSinceLastActivity > this.awayTimeout) {
          status = 'away';
        } else if (timeSinceLastActivity > this.idleTimeout) {
          status = 'idle';
        }
        
        // Update user status if changed
        const userId = this.currentUser.id;
        const currentUser = this.activeUsers.get(userId);
        
        if (currentUser && currentUser.status !== status) {
          this.updatePresence({
            ...currentUser,
            status,
            lastActive: new Date().toISOString()
          });
        }
      }
    }, 10000); // Check every 10 seconds
  }

  public registerActivity() {
    this.lastActivityTimestamp = Date.now();
    
    // If user was idle/away, immediately update status to online
    if (this.connectionStatus === 'connected' && this.currentUser) {
      const userId = this.currentUser.id;
      const currentUser = this.activeUsers.get(userId);
      
      if (currentUser && currentUser.status !== 'online') {
        this.updatePresence({
          ...currentUser,
          status: 'online',
          lastActive: new Date().toISOString()
        });
      }
    }
  }

  public connect(proposalId: string, user: User): Promise<boolean> {
    return new Promise((resolve, reject) => {
      if (this.socket && this.socket.connected && this.proposalId === proposalId) {
        this.log('Already connected to this proposal');
        resolve(true);
        return;
      }
      
      // Disconnect from previous proposal if any
      if (this.socket) {
        this.disconnect();
      }
      
      this.proposalId = proposalId;
      this.currentUser = user;
      this.connectionStatus = 'connecting';
      
      try {
        this.socket = io(`${this.serverUrl}/proposals`, {
          query: {
            proposalId,
            userId: user.id,
            userName: user.name || 'Anonymous',
          },
          reconnection: true,
          reconnectionAttempts: this.maxReconnectAttempts,
          reconnectionDelay: this.reconnectDelay,
        });
        
        this.socket.on('connect', () => {
          this.log('Connected to proposal:', proposalId);
          this.connectionStatus = 'connected';
          this.reconnectAttempts = 0;
          
          // Start heartbeat
          this.startHeartbeat();
          
          // Join the proposal room
          this.socket?.emit('join', {
            proposalId,
            user: {
              ...user,
              connectionId: this.socket?.id,
              lastActive: new Date().toISOString(),
              status: 'online',
              focusedSectionId: null,
            }
          });
          
          resolve(true);
        });
        
        this.socket.on('disconnect', () => {
          this.log('Disconnected from proposal');
          this.connectionStatus = 'disconnected';
          
          if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
          }
          
          // Attempt to reconnect
          if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            setTimeout(() => {
              if (this.proposalId && this.currentUser) {
                this.connect(this.proposalId, this.currentUser)
                  .catch(err => this.log('Reconnection failed:', err));
              }
            }, this.reconnectDelay * this.reconnectAttempts);
          }
        });
        
        this.socket.on('error', (error) => {
          this.log('Socket error:', error);
          this.connectionStatus = 'disconnected';
          reject(error);
        });
        
        // Handle incoming events
        this.setupEventListeners();
        
      } catch (error) {
        this.log('Connection error:', error);
        this.connectionStatus = 'disconnected';
        reject(error);
      }
    });
  }

  private setupEventListeners() {
    if (!this.socket) return;
    
    // Listen for user presence updates
    this.socket.on('presence', (data: { users: ActiveUser[] }) => {
      this.log('Received presence update:', data);
      
      // Update active users map
      data.users.forEach(user => {
        this.activeUsers.set(user.id, user);
      });
      
      // Remove users not in the update
      const currentUserIds = new Set(data.users.map(u => u.id));
      for (const [userId, _] of this.activeUsers) {
        if (!currentUserIds.has(userId)) {
          this.activeUsers.delete(userId);
        }
      }
      
      // Notify listeners
      this.notifyListeners('presence', Array.from(this.activeUsers.values()));
    });
    
    // Listen for content updates
    this.socket.on('content-update', (data: CollaborationUpdate) => {
      this.log('Received content update:', data);
      this.notifyListeners('content', data);
    });
    
    // Listen for cursor position updates
    this.socket.on('cursor-update', (data: CollaborationUpdate) => {
      this.log('Received cursor update:', data);
      
      // Update user's cursor position
      const user = this.activeUsers.get(data.userId);
      if (user && data.sectionId) {
        this.activeUsers.set(data.userId, {
          ...user,
          focusedSectionId: data.sectionId,
          cursorPosition: data.cursorPosition || null,
          lastActive: data.timestamp,
        });
      }
      
      this.notifyListeners('cursor', data);
    });
    
    // Listen for section lock updates
    this.socket.on('lock-update', (data: { locks: SectionLock[] }) => {
      this.log('Received lock update:', data);
      
      // Update section locks map
      this.sectionLocks.clear();
      data.locks.forEach(lock => {
        this.sectionLocks.set(lock.sectionId, lock);
      });
      
      this.notifyListeners('lock', Array.from(this.sectionLocks.values()));
    });
  }

  private startHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }
    
    this.heartbeatInterval = setInterval(() => {
      if (this.socket && this.socket.connected && this.currentUser) {
        this.socket.emit('heartbeat', {
          userId: this.currentUser.id,
          timestamp: new Date().toISOString(),
        });
      }
    }, 30000); // Send heartbeat every 30 seconds
  }

  public disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    
    this.proposalId = null;
    this.activeUsers.clear();
    this.sectionLocks.clear();
    this.connectionStatus = 'disconnected';
    this.log('Disconnected from collaboration service');
  }

  public updateContent(sectionId: string, content: string) {
    if (!this.socket || !this.socket.connected || !this.currentUser) {
      this.log('Cannot update content: not connected');
      return false;
    }
    
    // Register user activity
    this.registerActivity();
    
    const update: CollaborationUpdate = {
      type: 'content',
      userId: this.currentUser.id,
      userName: this.currentUser.name,
      sectionId,
      content,
      timestamp: new Date().toISOString(),
    };
    
    this.socket.emit('content-update', update);
    return true;
  }

  public updateCursorPosition(sectionId: string, position: { line: number; ch: number } | null) {
    if (!this.socket || !this.socket.connected || !this.currentUser) {
      this.log('Cannot update cursor: not connected');
      return false;
    }
    
    // Register user activity
    this.registerActivity();
    
    const update: CollaborationUpdate = {
      type: 'cursor',
      userId: this.currentUser.id,
      userName: this.currentUser.name,
      sectionId,
      cursorPosition: position,
      timestamp: new Date().toISOString(),
    };
    
    this.socket.emit('cursor-update', update);
    
    // Update local user data
    if (this.currentUser) {
      const userId = this.currentUser.id;
      const currentUser = this.activeUsers.get(userId);
      
      if (currentUser) {
        this.activeUsers.set(userId, {
          ...currentUser,
          focusedSectionId: sectionId,
          cursorPosition: position,
          lastActive: new Date().toISOString(),
        });
      }
    }
    
    return true;
  }

  public lockSection(sectionId: string): Promise<boolean> {
    return new Promise((resolve, reject) => {
      if (!this.socket || !this.socket.connected || !this.currentUser) {
        this.log('Cannot lock section: not connected');
        resolve(false);
        return;
      }
      
      // Check if section is already locked by someone else
      const existingLock = this.sectionLocks.get(sectionId);
      if (existingLock && existingLock.userId !== this.currentUser.id) {
        this.log('Section already locked by:', existingLock.userName);
        resolve(false);
        return;
      }
      
      // Register user activity
      this.registerActivity();
      
      this.socket.emit('lock-section', {
        sectionId,
        userId: this.currentUser.id,
        userName: this.currentUser.name,
        userImage: this.currentUser.image,
        timestamp: new Date().toISOString(),
      }, (response: { success: boolean, lock?: SectionLock }) => {
        if (response.success && response.lock) {
          this.sectionLocks.set(sectionId, response.lock);
          resolve(true);
        } else {
          resolve(false);
        }
      });
    });
  }

  public unlockSection(sectionId: string): Promise<boolean> {
    return new Promise((resolve, reject) => {
      if (!this.socket || !this.socket.connected || !this.currentUser) {
        this.log('Cannot unlock section: not connected');
        resolve(false);
        return;
      }
      
      // Check if section is locked by current user
      const existingLock = this.sectionLocks.get(sectionId);
      if (!existingLock || existingLock.userId !== this.currentUser.id) {
        this.log('Section not locked by current user');
        resolve(false);
        return;
      }
      
      // Register user activity
      this.registerActivity();
      
      this.socket.emit('unlock-section', {
        sectionId,
        userId: this.currentUser.id,
        timestamp: new Date().toISOString(),
      }, (response: { success: boolean }) => {
        if (response.success) {
          this.sectionLocks.delete(sectionId);
          resolve(true);
        } else {
          resolve(false);
        }
      });
    });
  }

  public updatePresence(userData: Partial<ActiveUser>) {
    if (!this.socket || !this.socket.connected || !this.currentUser) {
      this.log('Cannot update presence: not connected');
      return false;
    }
    
    const userId = this.currentUser.id;
    const currentUser = this.activeUsers.get(userId);
    
    if (!currentUser) {
      return false;
    }
    
    const updatedUser: ActiveUser = {
      ...currentUser,
      ...userData,
      lastActive: new Date().toISOString(),
    };
    
    this.socket.emit('presence-update', updatedUser);
    this.activeUsers.set(userId, updatedUser);
    return true;
  }

  public getActiveUsers(): ActiveUser[] {
    return Array.from(this.activeUsers.values());
  }

  public getSectionLocks(): SectionLock[] {
    return Array.from(this.sectionLocks.values());
  }

  public isSectionLocked(sectionId: string): SectionLock | null {
    return this.sectionLocks.get(sectionId) || null;
  }

  public canEditSection(sectionId: string): boolean {
    const lock = this.sectionLocks.get(sectionId);
    
    // If not locked, can edit
    if (!lock) return true;
    
    // If locked by current user, can edit
    return this.currentUser !== null && lock.userId === this.currentUser.id;
  }

  public addEventListener(event: string, callback: (data: any) => void) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    
    this.listeners.get(event)?.add(callback);
  }

  public removeEventListener(event: string, callback: (data: any) => void) {
    if (this.listeners.has(event)) {
      this.listeners.get(event)?.delete(callback);
    }
  }

  private notifyListeners(event: string, data: any) {
    if (this.listeners.has(event)) {
      this.listeners.get(event)?.forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          this.log('Error in event listener:', error);
        }
      });
    }
  }

  public getConnectionStatus(): 'connected' | 'connecting' | 'disconnected' {
    return this.connectionStatus;
  }
}

// Create a singleton instance
export const realTimeCollaborationService = new RealTimeCollaborationService({
  debug: process.env.NODE_ENV === 'development',
});

export default realTimeCollaborationService;
