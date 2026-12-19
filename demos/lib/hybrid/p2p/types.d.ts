import type { PubSub, PubSubEvents } from '@libp2p/interface-pubsub';
import type { GossipsubEvents } from '@chainsafe/libp2p-gossipsub';

/**
 * Message types for P2P communication
 */
export enum MessageType {
  USER_MESSAGE = 'user-message',
  ACK = 'ack',
  HEARTBEAT = 'heartbeat',
  SYNC_REQUEST = 'sync-request',
  SYNC_RESPONSE = 'sync-response',
}

/**
 * Base message interface
 */
export interface Message {
  /** Unique message ID */
  id: string;
  /** Message type */
  type: MessageType;
  /** Timestamp when message was created */
  timestamp: number;
  /** Message payload */
  data: any;
  /** Sender's peer ID */
  sender: string;
  /** Target peer ID (for direct messages) */
  targetPeer?: string;
  /** Whether this is an acknowledgment */
  isAck?: boolean;
  /** Whether this message requests an acknowledgment */
  ackRequested?: boolean;
  /** Number of retry attempts */
  retryCount?: number;
}

/**
 * Pending message waiting for acknowledgment
 */
export interface PendingMessage {
  /** The message being sent */
  message: Message;
  /** Resolve function for the message promise */
  resolve: () => void;
  /** Reject function for the message promise */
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
}

/**
 * P2P service events
 */
export enum P2PEvents {
  /** A new message was received */
  MESSAGE_RECEIVED = 'message:received',
  /** A message was successfully delivered */
  MESSAGE_DELIVERED = 'message:delivered',
  /** A message failed to be delivered */
  MESSAGE_FAILED = 'message:failed',
  /** Connected to a new peer */
  PEER_CONNECTED = 'peer:connected',
  /** Disconnected from a peer */
  PEER_DISCONNECTED = 'peer:disconnected',
  /** Discovered a new peer */
  PEER_DISCOVERED = 'peer:discovered',
  /** An error occurred */
  ERROR = 'error',
}

/**
 * GossipSub service interface
 */
export interface GossipSubService extends PubSub<GossipsubEvents> {
  start?(): Promise<void>;
  stop?(): Promise<void>;
}

// Extend the PubSub interface to include our methods
declare module '@libp2p/interface-pubsub' {
  interface PubSub<T extends PubSubEvents> {
    start?(): Promise<void>;
    stop?(): Promise<void>;
  }
}

// Extend the Libp2p interface with our services
declare module 'libp2p' {
  interface Libp2p {
    services: {
      pubsub?: GossipSubService;
    };
  }

  // Extend Libp2pOptions to include our services
  interface Libp2pOptions {
    services?: {
      pubsub?: (components: any) => GossipSubService;
    };
  }
}

// Extend the global Window interface for browser environment
declare global {
  interface Window {
    libp2p?: any;
  }
}
