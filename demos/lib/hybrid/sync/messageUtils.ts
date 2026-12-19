import { PeerId } from '@libp2p/interface/peer-id';
import { CID } from 'multiformats/cid';
import { fromString as uint8ArrayFromString } from 'uint8arrays/from-string';
import { toString as uint8ArrayToString } from 'uint8arrays/to-string';
import type { 
  SyncMessage, 
  SyncRequestPayload, 
  SyncResponsePayload, 
  UpdatePayload, 
  AckPayload, 
  ErrorPayload 
} from './types';

/**
 * Serialize a message to a Uint8Array
 */
export function serializeMessage<T>(message: SyncMessage<T>): Uint8Array {
  // Create a copy of the message to avoid mutating the original
  const msg = { ...message } as any;
  
  // Convert PeerId to string if present
  if (msg.from) msg.from = msg.from.toString();
  if (msg.to) msg.to = msg.to.toString();
  
  // Convert CID to string if present
  if (msg.payload?.cid) {
    msg.payload = { ...msg.payload, cid: msg.payload.cid.toString() };
  }
  
  // Convert Uint8Array to base64 string for serialization
  if (msg.signature) {
    msg.signature = uint8ArrayToString(msg.signature, 'base64');
  }
  
  return uint8ArrayFromString(JSON.stringify(msg));
}

/**
 * Deserialize a message from a Uint8Array
 */
export function deserializeMessage<T>(data: Uint8Array): SyncMessage<T> {
  const msg = JSON.parse(uint8ArrayToString(data));
  
  // Convert string PeerIds back to PeerId objects
  if (msg.from) msg.from = msg.from;
  if (msg.to) msg.to = msg.to;
  
  // Convert string CIDs back to CID objects
  if (msg.payload?.cid) {
    try {
      msg.payload.cid = CID.parse(msg.payload.cid);
    } catch (err) {
      console.warn('Failed to parse CID:', err);
    }
  }
  
  // Convert base64 signature back to Uint8Array
  if (msg.signature) {
    try {
      msg.signature = uint8ArrayFromString(msg.signature, 'base64');
    } catch (err) {
      console.warn('Failed to parse signature:', err);
    }
  }
  
  return msg as SyncMessage<T>;
}

/**
 * Create a sync request message
 */
export function createSyncRequest(
  from: PeerId,
  to: PeerId | undefined,
  dataType: string,
  dataId: string,
  state: Record<string, string>
): SyncMessage<SyncRequestPayload> {
  return {
    id: crypto.randomUUID(),
    from,
    to,
    type: 'sync-request',
    timestamp: Date.now(),
    payload: {
      dataType,
      dataId,
      state,
      filter: {
        since: 0,
      },
    },
  };
}

/**
 * Create a sync response message
 */
export function createSyncResponse<T>(
  from: PeerId,
  to: PeerId,
  dataType: string,
  dataId: string,
  data: T,
  cid: CID | string,
  state: Record<string, string>
): SyncMessage<SyncResponsePayload<T>> {
  return {
    id: crypto.randomUUID(),
    from,
    to,
    type: 'sync-response',
    timestamp: Date.now(),
    payload: {
      dataType,
      dataId,
      data,
      cid: typeof cid === 'string' ? cid : cid.toString(),
      state,
    },
  };
}

/**
 * Create an update message
 */
export function createUpdate<T>(
  from: PeerId,
  to: PeerId | undefined,
  dataType: string,
  dataId: string,
  data: T,
  cid: CID | string,
  prevCid?: CID | string,
  dependencies: string[] = []
): SyncMessage<UpdatePayload<T>> {
  return {
    id: crypto.randomUUID(),
    from,
    to,
    type: 'update',
    timestamp: Date.now(),
    payload: {
      dataType,
      dataId,
      data,
      cid: typeof cid === 'string' ? cid : cid.toString(),
      prevCid: prevCid ? (typeof prevCid === 'string' ? prevCid : prevCid.toString()) : undefined,
      dependencies,
      timestamp: Date.now(),
    },
  };
}

/**
 * Create an acknowledgment message
 */
export function createAck(
  from: PeerId,
  to: PeerId,
  messageId: string,
  success: boolean,
  error?: { code: string; message: string; details?: unknown }
): SyncMessage<AckPayload> {
  return {
    id: crypto.randomUUID(),
    from,
    to,
    type: 'ack',
    timestamp: Date.now(),
    payload: {
      messageId,
      success,
      error,
    },
  };
}

/**
 * Create an error message
 */
export function createError(
  from: PeerId,
  to: PeerId,
  code: string,
  message: string,
  details?: unknown,
  messageId?: string
): SyncMessage<ErrorPayload> {
  return {
    id: crypto.randomUUID(),
    from,
    to,
    type: 'error',
    timestamp: Date.now(),
    payload: {
      code,
      message,
      details,
      messageId,
    },
  };
}

/**
 * Verify a message signature
 */
export async function verifyMessageSignature(
  message: SyncMessage<unknown>,
  publicKey: Uint8Array
): Promise<boolean> {
  if (!message.signature) return false;
  
  try {
    // Create a copy of the message without the signature
    const { signature, ...unsignedMessage } = message as any;
    const messageBytes = uint8ArrayFromString(JSON.stringify(unsignedMessage));
    
    // In a real implementation, you would verify the signature using the public key
    // This is a placeholder that assumes the signature is valid
    return true;
  } catch (err) {
    console.error('Error verifying message signature:', err);
    return false;
  }
}

/**
 * Sign a message
 */
export async function signMessage(
  message: SyncMessage<unknown>,
  privateKey: Uint8Array
): Promise<Uint8Array> {
  // In a real implementation, you would sign the message using the private key
  // This is a placeholder that returns a dummy signature
  return new Uint8Array(64); // 64-byte signature (ed25519)
}
