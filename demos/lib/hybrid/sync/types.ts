import type { PeerId } from '@libp2p/interface/peer-id';

export interface SyncMessage<T = unknown> {
  // Unique message ID
  id: string;
  
  // Sender peer ID
  from: PeerId;
  
  // Target peer ID (empty for broadcast)
  to?: PeerId;
  
  // Message type
  type: 'sync-request' | 'sync-response' | 'update' | 'ack' | 'error';
  
  // Payload (depends on message type)
  payload: T;
  
  // Timestamp
  timestamp: number;
  
  // Message signature (signed by sender)
  signature?: string;
}

export interface SyncRequestPayload {
  // The type of data being synced (e.g., 'proposal', 'vote', 'poll', 'user')
  dataType: string;
  
  // The ID of the data being synced
  dataId: string;
  
  // The peer's current state (map of peer IDs to their latest CIDs)
  state: Record<string, string>;
  
  // Optional filter criteria
  filter?: {
    since?: number;
    limit?: number;
    author?: string;
    [key: string]: unknown;
  };
}

export interface SyncResponsePayload<T = unknown> {
  // The type of data being synced
  dataType: string;
  
  // The ID of the data being synced
  dataId: string;
  
  // The data (can be partial or full)
  data: T;
  
  // The CID of the data
  cid: string;
  
  // The peer's current state after applying this update
  state: Record<string, string>;
  
  // List of CIDs that are dependencies of this data
  dependencies?: string[];
}

export interface UpdatePayload<T = unknown> {
  // The type of data being updated
  dataType: string;
  
  // The ID of the data being updated
  dataId: string;
  
  // The updated data (can be a partial update)
  data: T;
  
  // The CID of the update
  cid: string;
  
  // The previous CID (for conflict resolution)
  prevCid?: string;
  
  // List of CIDs that are dependencies of this update
  dependencies?: string[];
  
  // Timestamp of the update
  timestamp: number;
}

export interface AckPayload {
  // The message ID being acknowledged
  messageId: string;
  
  // Whether the message was successfully processed
  success: boolean;
  
  // Error details (if any)
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ErrorPayload {
  // The error code
  code: string;
  
  // Human-readable error message
  message: string;
  
  // Additional error details
  details?: unknown;
  
  // The message ID that caused the error (if any)
  messageId?: string;
}

// Type guard for sync messages
export function isSyncMessage<T = unknown>(data: unknown): data is SyncMessage<T> {
  return (
    typeof data === 'object' &&
    data !== null &&
    'id' in data &&
    'from' in data &&
    'type' in data &&
    'payload' in data &&
    'timestamp' in data
  );
}

// Type guard for sync request messages
export function isSyncRequestMessage(msg: SyncMessage): msg is SyncMessage<SyncRequestPayload> {
  return msg.type === 'sync-request';
}

// Type guard for sync response messages
export function isSyncResponseMessage<T = unknown>(msg: SyncMessage): msg is SyncMessage<SyncResponsePayload<T>> {
  return msg.type === 'sync-response';
}

// Type guard for update messages
export function isUpdateMessage<T = unknown>(msg: SyncMessage): msg is SyncMessage<UpdatePayload<T>> {
  return msg.type === 'update';
}

// Type guard for ack messages
export function isAckMessage(msg: SyncMessage): msg is SyncMessage<AckPayload> {
  return msg.type === 'ack';
}

// Type guard for error messages
export function isErrorMessage(msg: SyncMessage): msg is SyncMessage<ErrorPayload> {
  return msg.type === 'error';
}
