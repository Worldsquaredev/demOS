import { Message, MessageType, PendingMessage, P2PEvents } from './types';
import { CoreP2PService } from './CoreP2PService';
import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';

/**
 * Configuration options for reliable messaging
 */
export interface ReliableMessagingOptions {
  /** Timeout for message acknowledgment in milliseconds */
  ackTimeout?: number;
  /** Maximum number of retry attempts */
  maxRetries?: number;
  /** Enable message deduplication */
  deduplicate?: boolean;
  /** Enable debug logging */
  debug?: boolean;
}

/**
 * Default options for reliable messaging
 */
const DEFAULT_OPTIONS: Required<ReliableMessagingOptions> = {
  ackTimeout: 10000, // 10 seconds
  maxRetries: 3,
  deduplicate: true,
  debug: false
};

/**
 * Reliable messaging layer for P2P communication
 */
export class ReliableMessaging extends EventEmitter {
  private p2pService: CoreP2PService;
  private options: Required<ReliableMessagingOptions>;
  private pendingMessages: Map<string, PendingMessage> = new Map();
  private messageQueue: PendingMessage[] = [];
  private isProcessingQueue = false;
  private seenMessages: Set<string> = new Set();
  private cleanupInterval: NodeJS.Timeout;

  constructor(p2pService: CoreP2PService, options: ReliableMessagingOptions = {}) {
    super();
    this.p2pService = p2pService;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    
    // Set up cleanup interval for expired messages
    this.cleanupInterval = setInterval(
      () => this.cleanupExpiredMessages(),
      this.options.ackTimeout / 2
    );

    // Set up message handler
    this.p2pService.on(P2PEvents.MESSAGE_RECEIVED, this.handleIncomingMessage.bind(this));
    
    this.log('Reliable messaging initialized');
  }

  /**
   * Send a reliable message to a peer or broadcast to all peers
   * @param message The message to send
   * @param peerId Optional peer ID to send directly to (broadcast if not specified)
   * @returns Promise that resolves when the message is acknowledged or all retries are exhausted
   */
  public async sendReliable(
    type: string,
    data: any,
    peerId?: string,
    options: { retries?: number; timeout?: number } = {}
  ): Promise<void> {
    const messageId = uuidv4();
    const retries = options.retries ?? this.options.maxRetries;
    const timeout = options.timeout ?? this.options.ackTimeout;

    const message: Message = {
      id: messageId,
      // Use provided message type or default to USER_MESSAGE
      type: (type as MessageType) || MessageType.USER_MESSAGE,
      timestamp: Date.now(),
      data,
      sender: this.p2pService.getPeerId()?.toString() || 'unknown',
      targetPeer: peerId,
      // This is a user-level message that expects an ACK in response
      isAck: false,
      ackRequested: true,
      retryCount: 0
    };

    const pendingMessage: PendingMessage = {
      message,
      resolve: () => {},
      reject: () => {},
      retryCount: 0,
      maxRetries: retries,
      timeout,
      timer: null,
      createdAt: Date.now(),
      lastSent: 0
    };

    // Create a promise that will be resolved when the message is acknowledged
    const promise = new Promise<void>((resolve, reject) => {
      pendingMessage.resolve = resolve;
      pendingMessage.reject = reject;
    });

    this.pendingMessages.set(messageId, pendingMessage);
    this.queueMessage(pendingMessage);

    return promise;
  }

  /**
   * Queue a message for sending
   * @param pendingMessage The pending message to queue
   */
  private queueMessage(pendingMessage: PendingMessage): void {
    this.messageQueue.push(pendingMessage);
    this.processQueue();
  }

  /**
   * Process the message queue
   */
  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue || this.messageQueue.length === 0) {
      return;
    }

    this.isProcessingQueue = true;

    try {
      while (this.messageQueue.length > 0) {
        const pendingMessage = this.messageQueue.shift();
        if (!pendingMessage) continue;

        // Skip if we've exceeded retries
        if (pendingMessage.retryCount >= pendingMessage.maxRetries) {
          this.log(`Message ${pendingMessage.message.id} exceeded max retries`);
          this.pendingMessages.delete(pendingMessage.message.id);
          pendingMessage.reject(new Error('Max retries exceeded'));
          continue;
        }

        // Send the message
        try {
          await this.sendMessage(pendingMessage);
          pendingMessage.retryCount++;
          pendingMessage.lastSent = Date.now();

          // Set up retry timer if not the last attempt
          if (pendingMessage.retryCount < pendingMessage.maxRetries) {
            pendingMessage.timer = setTimeout(
              () => this.queueMessage(pendingMessage),
              Math.min(1000 * Math.pow(2, pendingMessage.retryCount), 30000) // Exponential backoff with max 30s
            );
          }
        } catch (error) {
          this.log(`Error sending message ${pendingMessage.message.id}:`, error);
          this.queueMessage(pendingMessage); // Requeue on error
        }
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  /**
   * Send a message using the underlying P2P service
   * @param pendingMessage The pending message to send
   */
  private async sendMessage(pendingMessage: PendingMessage): Promise<void> {
    const { message } = pendingMessage;
    this.log(`Sending message ${message.id} (attempt ${pendingMessage.retryCount + 1}/${pendingMessage.maxRetries})`);
    
    if (message.targetPeer) {
      await this.p2pService.sendDirectMessage(message.targetPeer, message);
    } else {
      await this.p2pService.publish(message);
    }
  }

  /**
   * Handle an incoming message
   * @param message The received message
   */
  private handleIncomingMessage(message: Message): void {
    // Handle ACK messages
    if (message.isAck) {
      this.handleAck(message);
      return;
    }

    // Handle regular messages
    this.handleNewMessage(message);
  }

  /**
   * Handle a new incoming message
   * @param message The received message
   */
  private async handleNewMessage(message: Message): Promise<void> {
    // Check for duplicate messages
    if (this.options.deduplicate && this.seenMessages.has(message.id)) {
      this.log(`Duplicate message ${message.id} received, ignoring`);
      return;
    }

    // Add to seen messages
    if (this.options.deduplicate) {
      this.seenMessages.add(message.id);
    }

    // Send ACK if requested
    if (message.ackRequested) {
      await this.sendAck(message);
    }

    // Emit the message to be handled by the application
    this.emit('message', message);
  }

  /**
   * Handle an ACK message
   * @param ackMessage The ACK message
   */
  private handleAck(ackMessage: Message): void {
    const originalMessageId = ackMessage.data?.originalMessageId;
    if (!originalMessageId) return;

    const pendingMessage = this.pendingMessages.get(originalMessageId);
    if (!pendingMessage) return;

    // Clear the retry timer
    if (pendingMessage.timer) {
      clearTimeout(pendingMessage.timer);
    }

    // Remove from pending messages
    this.pendingMessages.delete(originalMessageId);

    // Resolve the promise
    pendingMessage.resolve();
    this.log(`Message ${originalMessageId} acknowledged`);
  }

  /**
   * Send an ACK for a received message
   * @param originalMessage The original message to acknowledge
   */
  private async sendAck(originalMessage: Message): Promise<void> {
    const ackMessage: Message = {
      id: uuidv4(),
      type: MessageType.ACK,
      timestamp: Date.now(),
      data: { originalMessageId: originalMessage.id },
      sender: this.p2pService.getPeerId()?.toString() || 'unknown',
      targetPeer: originalMessage.sender,
      isAck: true
    };

    if (originalMessage.sender) {
      await this.p2pService.sendDirectMessage(originalMessage.sender, ackMessage);
    } else {
      await this.p2pService.publish(ackMessage);
    }
  }

  /**
   * Clean up expired messages from the pending queue
   */
  private cleanupExpiredMessages(): void {
    const now = Date.now();
    const expiredMessages: string[] = [];

    for (const [id, pending] of this.pendingMessages.entries()) {
      if (now - pending.lastSent > pending.timeout) {
        expiredMessages.push(id);
      }
    }

    for (const id of expiredMessages) {
      const pending = this.pendingMessages.get(id);
      if (pending) {
        this.log(`Message ${id} expired after ${pending.timeout}ms`);
        pending.reject(new Error('Message delivery timed out'));
        this.pendingMessages.delete(id);
      }
    }

    // Clean up old seen messages (to prevent memory leaks)
    if (this.options.deduplicate) {
      // We could implement a more sophisticated cleanup if needed
      // For now, we'll just limit the size of the seen messages set
      const maxSeenMessages = 10000;
      if (this.seenMessages.size > maxSeenMessages) {
        const messagesArray = Array.from(this.seenMessages);
        this.seenMessages = new Set(messagesArray.slice(-maxSeenMessages));
      }
    }
  }

  /**
   * Log a debug message if debug mode is enabled
   */
  private log(...args: any[]): void {
    if (this.options.debug) {
      console.log('[ReliableMessaging]', ...args);
    }
  }

  /**
   * Clean up resources
   */
  public async stop(): Promise<void> {
    clearInterval(this.cleanupInterval);
    
    // Reject all pending messages
    for (const [id, pending] of this.pendingMessages.entries()) {
      if (pending.timer) {
        clearTimeout(pending.timer);
      }
      pending.reject(new Error('Service stopped'));
    }
    
    this.pendingMessages.clear();
    this.messageQueue = [];
    this.seenMessages.clear();
    
    this.removeAllListeners();
  }
}

/**
 * Create a new ReliableMessaging instance
 */
export const createReliableMessaging = (
  p2pService: CoreP2PService,
  options: ReliableMessagingOptions = {}
): ReliableMessaging => {
  return new ReliableMessaging(p2pService, options);
};

export default ReliableMessaging;
