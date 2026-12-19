import { EventEmitter } from 'events';
import { PeerId } from '@libp2p/interface/peer-id';
import { Libp2p } from 'libp2p';
import { v4 as uuidv4 } from 'uuid';
import { toString as uint8ArrayToString } from 'uint8arrays/to-string';
import { fromString as uint8ArrayFromString } from 'uint8arrays/from-string';
import logger from '../utils/logger';

export interface Message<T = any> {
  id: string;
  type: string;
  data: T;
  timestamp: number;
  sender: string;
  recipient?: string;
  ttl?: number;
  attempts?: number;
  maxAttempts?: number;
  ackRequired?: boolean;
  ackId?: string;
}

export interface MessageOptions {
  /**
   * Time-to-live in milliseconds
   * @default 30000 (30 seconds)
   */
  ttl?: number;
  
  /**
   * Maximum number of send attempts
   * @default 3
   */
  maxAttempts?: number;
  
  /**
   * Whether to wait for an acknowledgment
   * @default true
   */
  ackRequired?: boolean;
  
  /**
   * Timeout for waiting for an acknowledgment (ms)
   * @default 5000
   */
  ackTimeout?: number;
  
  /**
   * Whether to retry on failure
   * @default true
   */
  retryOnFailure?: boolean;
  
  /**
   * Initial delay before first retry (ms)
   * @default 1000
   */
  retryDelay?: number;
  
  /**
   * Whether to use exponential backoff for retries
   * @default true
   */
  exponentialBackoff?: boolean;
  
  /**
   * Maximum delay between retries (ms)
   * @default 15000
   */
  maxRetryDelay?: number;
}

export interface MessageHandler<T = any> {
  (message: Message<T>, peerId: PeerId): Promise<void> | void;
}

export class ReliableMessaging extends EventEmitter {
  private node: Libp2p;
  private options: Required<MessageOptions>;
  private messageHandlers: Map<string, MessageHandler> = new Map();
  private pendingMessages: Map<string, NodeJS.Timeout> = new Map();
  private receivedMessages: Set<string> = new Set();
  private messageQueue: Array<{
    message: Message;
    peerId: PeerId;
    attempt: number;
    nextRetry: number;
  }> = [];
  private isProcessingQueue = false;
  private ackTimeouts: Map<string, NodeJS.Timeout> = new Map();
  
  // Track message status
  private messageStatus: Map<string, {
    sent: number;
    delivered: boolean;
    ackReceived: boolean;
    lastAttempt: number;
    attempts: number;
  }> = new Map();

  constructor(node: Libp2p, options: MessageOptions = {}) {
    super();
    this.node = node;
    this.options = {
      ttl: 30000,
      maxAttempts: 3,
      ackRequired: true,
      ackTimeout: 5000,
      retryOnFailure: true,
      retryDelay: 1000,
      exponentialBackoff: true,
      maxRetryDelay: 15000,
      ...options
    };
    
    // Set up protocol handler
    this.setupProtocolHandler();
  }

  private setupProtocolHandler(): void {
    this.node.handle('/reliable-messaging/1.0.0', async ({ stream, connection }) => {
      try {
        const peerId = connection.remotePeer;
        
        // Read the message
        const data = await this.readStream(stream);
        const message = JSON.parse(uint8ArrayToString(data)) as Message;
        
        // Handle the message
        await this.handleIncomingMessage(message, peerId);
        
        // Send ACK if requested
        if (message.ackRequired) {
          await this.sendAck(peerId, message.id);
        }
      } catch (error) {
        logger.error('Error handling incoming message:', error);
      } finally {
        await stream.close();
      }
    });
  }

  private async readStream(stream: any): Promise<Uint8Array> {
    const chunks: Uint8Array[] = [];
    
    for await (const chunk of stream.source) {
      chunks.push(chunk);
    }
    
    return new Uint8Array(chunks.reduce((acc, chunk) => {
      const newArray = new Uint8Array(acc.length + chunk.length);
      newArray.set(acc, 0);
      newArray.set(chunk, acc.length);
      return newArray;
    }, new Uint8Array(0)));
  }

  private async handleIncomingMessage(message: Message, peerId: PeerId): Promise<void> {
    const messageId = message.id;
    
    // Check for duplicate message
    if (this.receivedMessages.has(messageId)) {
      logger.debug(`Received duplicate message ${messageId} from ${peerId.toString()}`);
      return;
    }
    
    // Add to received messages
    this.receivedMessages.add(messageId);
    
    // Check message TTL
    const now = Date.now();
    if (message.timestamp + (message.ttl || this.options.ttl) < now) {
      logger.debug(`Dropping expired message ${messageId} from ${peerId.toString()}`);
      return;
    }
    
    // Update message status
    this.messageStatus.set(messageId, {
      sent: message.timestamp,
      delivered: true,
      ackReceived: false,
      lastAttempt: now,
      attempts: 1
    });
    
    // Emit message event
    this.emit('message', message, peerId);
    
    // Call message handler if registered
    const handler = this.messageHandlers.get(message.type);
    if (handler) {
      try {
        await handler(message, peerId);
      } catch (error) {
        logger.error(`Error in message handler for type ${message.type}:`, error);
        this.emit('error', error, message, peerId);
      }
    }
  }

  private async sendAck(peerId: PeerId, messageId: string): Promise<void> {
    const ackMessage: Message = {
      id: uuidv4(),
      type: 'ack',
      data: { originalMessageId: messageId },
      timestamp: Date.now(),
      sender: this.node.peerId.toString(),
      recipient: peerId.toString(),
      ackRequired: false
    };
    
    await this.sendRaw(peerId, ackMessage);
  }

  private async sendRaw(peerId: PeerId, message: Message): Promise<void> {
    try {
      const stream = await this.node.dialProtocol(peerId, '/reliable-messaging/1.0.0');
      const data = uint8ArrayFromString(JSON.stringify(message));
      
      await stream.sink([data]);
      await stream.close();
      
      return;
    } catch (error) {
      logger.error(`Error sending message to ${peerId.toString()}:`, error);
      throw error;
    }
  }

  async send<T = any>(
    peerId: PeerId,
    type: string,
    data: T,
    options: MessageOptions = {}
  ): Promise<{ messageId: string; ack: Promise<boolean> }> {
    const messageId = uuidv4();
    const mergedOptions = { ...this.options, ...options };
    
    const message: Message<T> = {
      id: messageId,
      type,
      data,
      timestamp: Date.now(),
      sender: this.node.peerId.toString(),
      recipient: peerId.toString(),
      ttl: mergedOptions.ttl,
      attempts: 0,
      maxAttempts: mergedOptions.maxAttempts,
      ackRequired: mergedOptions.ackRequired
    };
    
    // Add to message status
    this.messageStatus.set(messageId, {
      sent: message.timestamp,
      delivered: false,
      ackReceived: false,
      lastAttempt: 0,
      attempts: 0
    });
    
    // Queue the message
    this.queueMessage(message, peerId, 0, 0);
    
    // Process the queue if not already processing
    if (!this.isProcessingQueue) {
      this.processQueue().catch(error => {
        logger.error('Error processing message queue:', error);
      });
    }
    
    // Return a promise that resolves when the message is acknowledged
    let resolveAck: (value: boolean) => void;
    const ackPromise = new Promise<boolean>(resolve => {
      resolveAck = resolve;
    });
    
    if (mergedOptions.ackRequired) {
      // Set up ACK timeout
      const ackTimeout = setTimeout(() => {
        this.handleAckTimeout(messageId);
        resolveAck(false);
      }, mergedOptions.ackTimeout);
      
      this.ackTimeouts.set(messageId, ackTimeout);
    } else {
      resolveAck(true);
    }
    
    return { messageId, ack: ackPromise };
  }

  private queueMessage(
    message: Message,
    peerId: PeerId,
    attempt: number,
    nextRetry: number
  ): void {
    this.messageQueue.push({
      message,
      peerId,
      attempt,
      nextRetry
    });
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue || this.messageQueue.length === 0) {
      return;
    }
    
    this.isProcessingQueue = true;
    
    try {
      while (this.messageQueue.length > 0) {
        const now = Date.now();
        const item = this.messageQueue[0];
        
        // Skip if not ready to retry
        if (now < item.nextRetry) {
          await new Promise(resolve => setTimeout(resolve, item.nextRetry - now));
          continue;
        }
        
        // Remove from queue
        this.messageQueue.shift();
        
        const { message, peerId, attempt } = item;
        const messageId = message.id;
        
        // Check max attempts
        if (attempt >= (message.maxAttempts || this.options.maxAttempts)) {
          logger.warn(`Max attempts (${message.maxAttempts}) reached for message ${messageId}`);
          this.emit('message:failed', message, peerId);
          continue;
        }
        
        try {
          // Update message status
          const status = this.messageStatus.get(messageId);
          if (status) {
            status.attempts = attempt + 1;
            status.lastAttempt = now;
          }
          
          // Send the message
          await this.sendRaw(peerId, message);
          
          // Update status
          if (status) {
            status.delivered = true;
          }
          
          this.emit('message:sent', message, peerId);
          
          // If no ACK required, we're done
          if (!message.ackRequired) {
            this.messageStatus.delete(messageId);
            this.emit('message:acknowledged', message, peerId);
          }
          
        } catch (error) {
          logger.error(`Error sending message ${messageId} (attempt ${attempt + 1}):`, error);
          
          // Calculate next retry delay
          const retryDelay = this.calculateRetryDelay(attempt);
          const nextRetry = now + retryDelay;
          
          // Requeue if needed
          if (this.options.retryOnFailure) {
            this.queueMessage(message, peerId, attempt + 1, nextRetry);
          } else {
            this.emit('message:failed', message, peerId, error);
          }
        }
        
        // Small delay between messages to avoid flooding
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  private calculateRetryDelay(attempt: number): number {
    if (!this.options.exponentialBackoff) {
      return this.options.retryDelay;
    }
    
    const delay = Math.min(
      this.options.retryDelay * Math.pow(2, attempt),
      this.options.maxRetryDelay
    );
    
    // Add jitter (0.5 to 1.5 of the delay)
    return delay * (0.5 + Math.random());
  }

  handleAck(messageId: string): void {
    // Clear ACK timeout
    const ackTimeout = this.ackTimeouts.get(messageId);
    if (ackTimeout) {
      clearTimeout(ackTimeout);
      this.ackTimeouts.delete(messageId);
    }
    
    // Update message status
    const status = this.messageStatus.get(messageId);
    if (status) {
      status.ackReceived = true;
      this.emit('message:acknowledged', messageId);
    }
  }

  private handleAckTimeout(messageId: string): void {
    // Handle ACK timeout
    this.emit('message:timeout', messageId);
    this.messageStatus.delete(messageId);
  }

  onMessage<T = any>(type: string, handler: MessageHandler<T>): void {
    this.messageHandlers.set(type, handler);
  }

  offMessage(type: string): void {
    this.messageHandlers.delete(type);
  }

  getMessageStatus(messageId: string) {
    return this.messageStatus.get(messageId);
  }

  cleanup(): void {
    // Clear all timeouts
    for (const timeout of this.pendingMessages.values()) {
      clearTimeout(timeout);
    }
    
    for (const timeout of this.ackTimeouts.values()) {
      clearTimeout(timeout);
    }
    
    this.pendingMessages.clear();
    this.ackTimeouts.clear();
    this.messageQueue = [];
    this.receivedMessages.clear();
    this.messageStatus.clear();
  }
}

export default ReliableMessaging;
