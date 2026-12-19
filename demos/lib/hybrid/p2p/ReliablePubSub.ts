import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import { CoreP2PService } from './CoreP2PService';
import { Message, MessageType } from './types.d';

/**
 * Configuration options for reliable PubSub
 */
export interface ReliablePubSubOptions {
  /** Timeout for message acknowledgment in milliseconds */
  ackTimeout?: number;
  /** Maximum number of retry attempts */
  maxRetries?: number;
  /** Enable message deduplication */
  deduplicate?: boolean;
  /** Enable debug logging */
  debug?: boolean;
  /** Time to keep messages in the seen cache (ms) */
  seenMessageTTL?: number;
}

/**
 * Default options for reliable PubSub
 */
const DEFAULT_OPTIONS: Required<ReliablePubSubOptions> = {
  ackTimeout: 10000, // 10 seconds
  maxRetries: 3,
  deduplicate: true,
  debug: false,
  seenMessageTTL: 60000 * 5 // 5 minutes
};

/**
 * Interface for pending PubSub messages
 */
export interface PendingPubSubMessage {
  /** The message ID */
  id: string;
  /** The topic to publish to */
  topic: string;
  /** The data to publish */
  data: Uint8Array;
  /** Promise resolve function */
  resolve: () => void;
  /** Promise reject function */
  reject: (reason?: any) => void;
  /** Number of retry attempts made */
  retryCount: number;
  /** Maximum number of retry attempts */
  maxRetries: number;
  /** Timeout in milliseconds */
  timeout: number;
  /** Retry timer */
  timer: NodeJS.Timeout | null;
  /** When the message was created */
  createdAt: number;
  /** When the message was last sent */
  lastSent: number;
  /** List of peers that have acknowledged the message */
  acknowledgedBy: Set<string>;
  /** Minimum number of acknowledgments needed */
  minAcks?: number;
}

/**
 * Interface for seen messages cache entry
 */
interface SeenMessage {
  /** The message ID */
  id: string;
  /** When the message was first seen */
  timestamp: number;
  /** The sender's peer ID */
  sender: string;
}

/**
 * ReliablePubSub provides reliability mechanisms for PubSub messaging
 * including message deduplication, acknowledgments, and retries.
 *
 * Key features:
 * - Message acknowledgment: Ensures messages are delivered to subscribers
 * - Automatic retries: Resends messages that aren't acknowledged
 * - Deduplication: Prevents duplicate message processing
 * - Configurable timeouts: Customize retry intervals and message expiration
 * - Minimal acknowledgments: Specify how many peers must acknowledge a message
 *
 * @example
 * ```typescript
 * // Create a ReliablePubSub instance
 * const reliablePubSub = new ReliablePubSub(p2pService, {
 *   ackTimeout: 5000,
 *   maxRetries: 3,
 *   deduplicate: true
 * });
 *
 * // Subscribe to a topic
 * const unsubscribe = await reliablePubSub.subscribe('my-topic', (data, from, topic) => {
 *   console.log(`Received message from ${from} on ${topic}:`, data);
 * });
 *
 * // Publish to a topic with reliability
 * await reliablePubSub.publish('my-topic', { hello: 'world' });
 *
 * // Later, unsubscribe
 * await unsubscribe();
 * ```
 */
export class ReliablePubSub extends EventEmitter {
  private p2pService: CoreP2PService;
  private options: Required<ReliablePubSubOptions>;
  private pendingMessages: Map<string, PendingPubSubMessage> = new Map();
  private seenMessages: Map<string, SeenMessage> = new Map();
  private topicSubscriptions: Map<string, (data: Uint8Array, from: string, topic: string) => void> = new Map();
  private cleanupInterval: NodeJS.Timeout;

  /**
   * Create a new ReliablePubSub instance
   * @param p2pService The CoreP2PService instance
   * @param options Configuration options
   */
  constructor(p2pService: CoreP2PService, options: ReliablePubSubOptions = {}) {
    super();
    this.p2pService = p2pService;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    
    // Set up cleanup interval for expired messages and seen cache
    this.cleanupInterval = setInterval(
      () => this.cleanup(),
      this.options.ackTimeout / 2
    );
    
    this.log('ReliablePubSub initialized');
  }

  /**
   * Publish a message to a topic with reliability guarantees including acknowledgments and automatic retries.
   * 
   * The publish operation will complete when either:
   * 1. The message has been acknowledged by at least one peer (or minAcks peers if specified)
   * 2. All retry attempts have been exhausted
   * 
   * @param topic The topic to publish to
   * @param data The data to publish (can be Uint8Array, string, or any JSON-serializable object)
   * @param options Additional options for publishing
   * @param options.retries Maximum number of retry attempts (defaults to options.maxRetries)
   * @param options.timeout Timeout in milliseconds before retrying (defaults to options.ackTimeout)
   * @param options.minAcks Minimum number of acknowledgments required (defaults to 1)
   * @returns Promise that resolves when the message is acknowledged or all retries are exhausted
   * @throws Error if message delivery fails after all retries
   */
  public async publish(
    topic: string,
    data: Uint8Array | string | object,
    options: { 
      retries?: number; 
      timeout?: number;
      minAcks?: number;
    } = {}
  ): Promise<void> {
    const messageId = uuidv4();
    const retries = options.retries ?? this.options.maxRetries;
    const timeout = options.timeout ?? this.options.ackTimeout;
    
    // Encode data if it's not already a Uint8Array
    const dataToPublish = data instanceof Uint8Array 
      ? data 
      : new TextEncoder().encode(typeof data === 'string' ? data : JSON.stringify(data));
    
    // Create a wrapper message with metadata for reliability
    const wrappedData = this.wrapMessage(messageId, dataToPublish);
    
    // Create a pending message entry
    const pendingMessage: PendingPubSubMessage = {
      id: messageId,
      topic,
      data: wrappedData,
      resolve: () => {},
      reject: () => {},
      retryCount: 0,
      maxRetries: retries,
      timeout,
      timer: null,
      createdAt: Date.now(),
      lastSent: 0,
      acknowledgedBy: new Set<string>(),
      minAcks: options.minAcks
    };
    
    // Create a promise that will be resolved when the message is acknowledged
    const promise = new Promise<void>((resolve, reject) => {
      pendingMessage.resolve = resolve;
      pendingMessage.reject = reject;
    });
    
    // Add to pending messages
    this.pendingMessages.set(messageId, pendingMessage);
    
    // Start the publish process
    await this.publishPending(pendingMessage);
    
    return promise;
  }

  /**
   * Subscribe to a topic with reliability guarantees including automatic acknowledgments and deduplication.
   * 
   * This method enhances the standard pubsub subscription with:
   * - Automatic acknowledgment of received messages
   * - Deduplication of messages (if enabled in options)
   * - Extraction of the original message data from reliability metadata
   * 
   * @param topic The topic to subscribe to
   * @param handler The handler function for received messages
   * @param handler.data The original message data (with reliability metadata removed)
   * @param handler.from The peer ID of the sender
   * @param handler.topic The topic the message was received on
   * @returns Function to unsubscribe from the topic
   * @example
   * ```typescript
   * const unsubscribe = await reliablePubSub.subscribe('my-topic', (data, from, topic) => {
   *   console.log(`Received message from ${from} on ${topic}:`, new TextDecoder().decode(data));
   * });
   * 
   * // Later, to unsubscribe
   * await unsubscribe();
   * ```
   */
  public async subscribe(
    topic: string,
    handler: (data: Uint8Array, from: string, topic: string) => void
  ): Promise<() => Promise<void>> {
    // Create a wrapper handler that processes reliability metadata
    const wrappedHandler = async (data: Uint8Array, from: string, topic: string) => {
      try {
        // Unwrap the message to extract original data and metadata
        const { id, originalData, isAck, originalMessageId } = this.unwrapMessage(data);
        
        // If this is an ACK message, process it
        if (isAck && originalMessageId) {
          this.handleAck(originalMessageId, from);
          return;
        }
        
        // Check for duplicates if deduplication is enabled
        if (this.options.deduplicate) {
          if (this.hasSeenMessage(id, from)) {
            this.log(`Duplicate message ${id} from ${from}, ignoring`);
            return;
          }
          
          // Mark as seen
          this.markMessageSeen(id, from);
        }
        
        // Send an ACK for this message
        await this.sendAck(topic, id, from);
        
        // Pass the original data to the handler
        handler(originalData, from, topic);
      } catch (error) {
        console.error(`Error processing message on topic ${topic}:`, error);
      }
    };
    
    // Store the handler for later reference
    this.topicSubscriptions.set(topic, wrappedHandler);
    
    // Subscribe using the CoreP2PService
    const unsubscribe = await this.p2pService.subscribe(
      topic,
      wrappedHandler,
      { reliable: false } // Use standard subscription, we handle reliability ourselves
    );
    
    // Return a function to unsubscribe
    return async () => {
      this.topicSubscriptions.delete(topic);
      await unsubscribe();
    };
  }

  /**
   * Publish a pending message with retry logic.
   * 
   * This method handles the actual publishing of messages and implements the retry mechanism:
   * 1. If the maximum retry count is exceeded, the message is rejected
   * 2. Otherwise, the message is published and a retry timer is set
   * 3. If no acknowledgment is received before the timeout, the message is retried
   * 
   * @param pendingMessage The pending message to publish
   */
  private async publishPending(pendingMessage: PendingPubSubMessage): Promise<void> {
    if (pendingMessage.retryCount > pendingMessage.maxRetries) {
      pendingMessage.reject(new Error(`Failed to publish message after ${pendingMessage.maxRetries} retries`));
      this.pendingMessages.delete(pendingMessage.id);
      return;
    }
    
    try {
      // Update retry count and last sent time
      pendingMessage.retryCount++;
      pendingMessage.lastSent = Date.now();
      
      // Publish the message
      await this.p2pService.publish(pendingMessage.topic, pendingMessage.data);
      
      this.log(`Published message ${pendingMessage.id} to topic ${pendingMessage.topic} (attempt ${pendingMessage.retryCount}/${pendingMessage.maxRetries + 1})`);
      
      // Set up a timer for retry if needed
      pendingMessage.timer = setTimeout(() => {
        // Check if we've received enough acknowledgments
        if (this.hasReceivedEnoughAcks(pendingMessage)) {
          pendingMessage.resolve();
          this.pendingMessages.delete(pendingMessage.id);
          return;
        }
        
        // Retry publishing
        this.publishPending(pendingMessage).catch(error => {
          console.error(`Error retrying message ${pendingMessage.id}:`, error);
        });
      }, pendingMessage.timeout);
    } catch (error) {
      console.error(`Error publishing message ${pendingMessage.id}:`, error);
      
      // Set up a timer for retry
      pendingMessage.timer = setTimeout(() => {
        this.publishPending(pendingMessage).catch(error => {
          console.error(`Error retrying message ${pendingMessage.id}:`, error);
        });
      }, pendingMessage.timeout);
    }
  }

  /**
   * Handle an acknowledgment for a message.
   * 
   * When an acknowledgment is received:
   * 1. The peer is added to the list of peers that have acknowledged the message
   * 2. If enough acknowledgments have been received, the message is considered delivered
   * 3. The retry timer is cleared and the publish promise is resolved
   * 
   * @param messageId The ID of the original message
   * @param from The peer ID that sent the ACK
   */
  private handleAck(messageId: string, from: string): void {
    const pendingMessage = this.pendingMessages.get(messageId);
    if (!pendingMessage) return;
    
    // Add to acknowledged peers
    pendingMessage.acknowledgedBy.add(from);
    
    this.log(`Received ACK for message ${messageId} from ${from} (${pendingMessage.acknowledgedBy.size} acks)`);
    
    // Check if we've received enough acknowledgments
    if (this.hasReceivedEnoughAcks(pendingMessage)) {
      // Clear the retry timer
      if (pendingMessage.timer) {
        clearTimeout(pendingMessage.timer);
      }
      
      // Resolve the promise
      pendingMessage.resolve();
      this.pendingMessages.delete(messageId);
      
      this.log(`Message ${messageId} successfully delivered (${pendingMessage.acknowledgedBy.size} acks)`);
    }
  }

  /**
   * Check if a message has received enough acknowledgments to be considered delivered.
   * 
   * A message is considered delivered when either:
   * 1. It has received at least the minimum number of acknowledgments specified (minAcks)
   * 2. If no minimum is specified, at least one peer has acknowledged the message
   * 
   * @param pendingMessage The pending message
   * @returns Whether the message has received enough acknowledgments
   */
  private hasReceivedEnoughAcks(pendingMessage: PendingPubSubMessage): boolean {
    // If minAcks is specified, check if we've received enough
    if (pendingMessage.minAcks !== undefined) {
      return pendingMessage.acknowledgedBy.size >= pendingMessage.minAcks;
    }
    
    // Otherwise, consider it acknowledged if at least one peer has acknowledged it
    return pendingMessage.acknowledgedBy.size > 0;
  }

  /**
   * Send an acknowledgment for a received message.
   * 
   * This creates a special ACK message that contains:
   * - A flag indicating it's an acknowledgment
   * - The ID of the original message being acknowledged
   * 
   * The ACK is published to the same topic as the original message
   * so that the original sender can receive it.
   * 
   * @param topic The topic the message was received on
   * @param originalMessageId The ID of the message to acknowledge
   * @param to The peer ID to send the ACK to
   */
  private async sendAck(topic: string, originalMessageId: string, to: string): Promise<void> {
    try {
      // Create an ACK message
      const ackData = {
        isAck: true,
        originalMessageId
      };
      
      // Encode the ACK message
      const encodedAck = new TextEncoder().encode(JSON.stringify(ackData));
      
      // Publish the ACK
      await this.p2pService.publish(topic, encodedAck);
      
      this.log(`Sent ACK for message ${originalMessageId} to ${to} on topic ${topic}`);
    } catch (error) {
      console.error(`Error sending ACK for message ${originalMessageId}:`, error);
    }
  }

  /**
   * Wrap a message with reliability metadata for tracking and acknowledgment.
   * 
   * The wrapped message includes:
   * - A unique message ID
   * - The original message data
   * - A timestamp for tracking message age
   * - The sender's peer ID
   * - A flag indicating this is not an acknowledgment
   * 
   * @param id The message ID
   * @param data The original data
   * @returns The wrapped message as a Uint8Array ready for transmission
   */
  private wrapMessage(id: string, data: Uint8Array): Uint8Array {
    const wrapper = {
      id,
      originalData: Array.from(data), // Convert to array for JSON serialization
      timestamp: Date.now(),
      sender: this.p2pService.getPeerId(),
      isAck: false
    };
    
    return new TextEncoder().encode(JSON.stringify(wrapper));
  }

  /**
   * Unwrap a message to extract original data and metadata.
   * 
   * This parses the JSON-encoded message and extracts:
   * - The message ID
   * - The original message data
   * - The timestamp when the message was created
   * - The sender's peer ID
   * - Whether this is an acknowledgment message
   * - If it's an acknowledgment, the ID of the original message being acknowledged
   * 
   * @param wrappedData The wrapped message as received from the network
   * @returns The unwrapped message components
   */
  private unwrapMessage(wrappedData: Uint8Array): {
    id: string;
    originalData: Uint8Array;
    timestamp: number;
    sender: string;
    isAck: boolean;
    originalMessageId?: string;
  } {
    const decoded = new TextDecoder().decode(wrappedData);
    const wrapper = JSON.parse(decoded);
    
    return {
      id: wrapper.id,
      originalData: new Uint8Array(wrapper.originalData || []),
      timestamp: wrapper.timestamp,
      sender: wrapper.sender,
      isAck: wrapper.isAck || false,
      originalMessageId: wrapper.originalMessageId
    };
  }

  /**
   * Check if a message has been seen before to implement deduplication.
   * 
   * Messages are identified by a combination of their ID and sender to ensure
   * that messages with the same ID from different senders are treated as distinct.
   * 
   * @param id The message ID
   * @param sender The sender's peer ID
   * @returns Whether the message has been seen before
   */
  private hasSeenMessage(id: string, sender: string): boolean {
    return this.seenMessages.has(`${sender}:${id}`);
  }

  /**
   * Mark a message as seen for deduplication purposes.
   * 
   * Adds the message to the seen cache with the current timestamp.
   * Messages in the seen cache will be automatically removed after
   * the configured TTL (seenMessageTTL) has elapsed.
   * 
   * @param id The message ID
   * @param sender The sender's peer ID
   */
  private markMessageSeen(id: string, sender: string): void {
    this.seenMessages.set(`${sender}:${id}`, {
      id,
      timestamp: Date.now(),
      sender
    });
  }

  /**
   * Clean up expired messages and seen cache.
   * 
   * This method is called periodically to:
   * - Remove expired pending messages and reject their promises
   * - Clean up the seen messages cache to prevent memory leaks
   * 
   * The cleanup interval is set to half of the acknowledgment timeout
   * to ensure timely cleanup of resources.
   */
  private cleanup(): void {
    const now = Date.now();
    
    // Clean up expired pending messages
    for (const [id, message] of this.pendingMessages.entries()) {
      if (now - message.createdAt > message.timeout * (message.maxRetries + 1)) {
        if (message.timer) {
          clearTimeout(message.timer);
        }
        
        message.reject(new Error('Message delivery timed out'));
        this.pendingMessages.delete(id);
        
        this.log(`Message ${id} expired after ${message.timeout * (message.maxRetries + 1)}ms`);
      }
    }
    
    // Clean up expired seen messages
    for (const [key, message] of this.seenMessages.entries()) {
      if (now - message.timestamp > this.options.seenMessageTTL) {
        this.seenMessages.delete(key);
      }
    }
  }

  /**
   * Log a debug message if debug mode is enabled.
   * 
   * All logs are prefixed with [ReliablePubSub] for easy identification.
   * This is useful for troubleshooting message delivery issues.
   * 
   * @param args Arguments to log
   */
  private log(...args: any[]): void {
    if (this.options.debug) {
      console.log('[ReliablePubSub]', ...args);
    }
  }

  /**
   * Stop the ReliablePubSub service and clean up all resources.
   * 
   * This method:
   * - Clears all timers and intervals
   * - Rejects all pending messages
   * - Clears all internal caches and subscriptions
   * - Removes all event listeners
   * 
   * @returns Promise that resolves when the service has been stopped
   */
  public async stop(): Promise<void> {
    clearInterval(this.cleanupInterval);
    
    // Reject all pending messages
    for (const [id, message] of this.pendingMessages.entries()) {
      if (message.timer) {
        clearTimeout(message.timer);
      }
      
      message.reject(new Error('Service stopped'));
    }
    
    this.pendingMessages.clear();
    this.seenMessages.clear();
    this.topicSubscriptions.clear();
    
    this.removeAllListeners();
  }
}

/**
 * Create a new ReliablePubSub instance
 */
export const createReliablePubSub = (
  p2pService: CoreP2PService,
  options: ReliablePubSubOptions = {}
): ReliablePubSub => {
  return new ReliablePubSub(p2pService, options);
};

export default ReliablePubSub;
