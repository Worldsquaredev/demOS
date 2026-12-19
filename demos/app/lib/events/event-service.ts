// Minimal EventEmitter — Node's `events`/`stream` builtins can't be
// bundled for the browser, and this service only needs on/off/emit.
class EventEmitter {
  private listeners: Map<string, Set<(data: any) => void>> = new Map();

  setMaxListeners(_n: number): this {
    return this;
  }

  on(channel: string, listener: (data: any) => void): this {
    const set = this.listeners.get(channel) ?? new Set();
    set.add(listener);
    this.listeners.set(channel, set);
    return this;
  }

  off(channel: string, listener: (data: any) => void): this {
    const set = this.listeners.get(channel);
    if (set) {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(channel);
    }
    return this;
  }

  emit(channel: string, data: any): boolean {
    const set = this.listeners.get(channel);
    if (!set) return false;
    for (const listener of Array.from(set)) listener(data);
    return true;
  }
}

// This is a simple in-memory implementation that can be replaced with a decentralized solution
export class EventService extends EventEmitter {
  private static instance: EventService;
  private subscriptions: Map<string, Set<string>> = new Map();

  private constructor() {
    super();
    // Set max listeners to a high number to avoid memory leak warnings
    this.setMaxListeners(100);
  }

  public static getInstance(): EventService {
    if (!EventService.instance) {
      EventService.instance = new EventService();
    }
    return EventService.instance;
  }

  public subscribe(channel: string, userId: string, callback: (data: any) => void): () => void {
    if (!this.subscriptions.has(channel)) {
      this.subscriptions.set(channel, new Set());
    }
    
    const channelSubscriptions = this.subscriptions.get(channel)!;
    const listener = (data: any) => {
      // Only emit to the specific user if userId is provided in the data
      if (!data.userId || data.userId === userId) {
        callback(data);
      }
    };
    
    this.on(channel, listener);
    channelSubscriptions.add(userId);
    
    // Return unsubscribe function
    return () => {
      this.off(channel, listener);
      channelSubscriptions.delete(userId);
      if (channelSubscriptions.size === 0) {
        this.subscriptions.delete(channel);
      }
    };
  }

  public publish(channel: string, data: any): void {
    this.emit(channel, data);
    
    // For system-wide events (no specific user)
    if (!data.userId) {
      // Could broadcast to connected nodes in a distributed system
      console.log(`Broadcasting to channel: ${channel}`, data);
    }
  }

  public getSubscribers(channel: string): string[] {
    return Array.from(this.subscriptions.get(channel) || []);
  }
}

export const eventService = EventService.getInstance();
