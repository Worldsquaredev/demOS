import { Libp2p } from 'libp2p';
import { CID } from 'multiformats/cid';
import { PeerId } from '@libp2p/interface/peer-id';
import { v4 as uuidv4 } from 'uuid';
import { CRDT } from '../models/crdt/CRDT';
import { LWWMap } from '../models/crdt/LWWMap';
import { LWWRegister } from '../models/crdt/LWWRegister';
import { 
  SyncMessage, 
  SyncRequestPayload, 
  SyncResponsePayload, 
  UpdatePayload, 
  AckPayload, 
  ErrorPayload,
  isSyncMessage,
  isSyncRequestMessage,
  isSyncResponseMessage,
  isUpdateMessage,
  isAckMessage,
  isErrorMessage
} from './types';

type SyncHandler<T> = (data: T, from: PeerId) => Promise<void>;

export class SyncService {
  private node: Libp2p;
  private readonly protocol = '/demos/sync/1.0.0';
  private readonly syncInterval: number;
  private syncTimers: Map<string, NodeJS.Timeout> = new Map();
  private handlers: Map<string, SyncHandler<unknown>> = new Map();
  private pendingSyncs: Map<string, (success: boolean) => void> = new Map();
  private peerStates: Map<string, Map<string, string>> = new Map(); // peerId -> dataType -> cid
  private dataStores: Map<string, Map<string, CRDT<unknown>>> = new Map(); // dataType -> dataId -> CRDT
  private messageQueue: Map<string, { message: SyncMessage; retries: number }> = new Map();
  private maxRetries = 3;
  private retryDelay = 1000; // 1 second

  constructor(node: Libp2p, options: { syncInterval?: number } = {}) {
    this.node = node;
    this.syncInterval = options.syncInterval || 30000; // 30 seconds

    // Register protocol handler
    this.node.handle(this.protocol, async ({ connection, stream }) => {
      try {
        const data = await this.readStream(stream);
        const message = JSON.parse(data.toString());
        
        if (isSyncMessage(message)) {
          await this.handleMessage(message);
        } else {
          console.warn('Received invalid sync message:', message);
        }
      } catch (error) {
        console.error('Error handling sync message:', error);
      } finally {
        await stream.close();
      }
    });

    // Handle peer disconnections
    this.node.addEventListener('peer:disconnect', (evt) => {
      const peerId = evt.detail.toString();
      this.peerStates.delete(peerId);
      
      // Clear any pending syncs for this peer
      for (const [id, resolve] of this.pendingSyncs.entries()) {
        if (id.startsWith(peerId)) {
          resolve(false);
          this.pendingSyncs.delete(id);
        }
      }
    });

    // Start periodic sync
    this.startPeriodicSync();
  }

  /**
   * Register a data store for synchronization
   */
  registerDataStore<T>(dataType: string, store: Map<string, CRDT<T>>): void {
    this.dataStores.set(dataType, store as Map<string, CRDT<unknown>>);
  }

  /**
   * Register a handler for a specific data type
   */
  on<T>(dataType: string, handler: SyncHandler<T>): void {
    this.handlers.set(dataType, handler as SyncHandler<unknown>);
  }

  /**
   * Start periodic synchronization with connected peers
   */
  private startPeriodicSync(): void {
    const sync = async () => {
      try {
        await this.syncAll();
      } catch (error) {
        console.error('Periodic sync failed:', error);
      } finally {
        // Schedule next sync
        const timer = setTimeout(sync, this.syncInterval);
        this.syncTimers.set('periodic', timer);
      }
    };

    // Initial sync after a short delay
    setTimeout(sync, 5000);
  }

  /**
   * Stop the sync service
   */
  async stop(): Promise<void> {
    // Clear all timers
    for (const timer of this.syncTimers.values()) {
      clearTimeout(timer);
    }
    this.syncTimers.clear();

    // Reject all pending syncs
    for (const resolve of this.pendingSyncs.values()) {
      resolve(false);
    }
    this.pendingSyncs.clear();

    // Unregister protocol handler
    await this.node.unhandle(this.protocol);
  }

  /**
   * Synchronize all data stores with all connected peers
   */
  async syncAll(): Promise<void> {
    const peers = this.node.getPeers();
    const syncPromises = peers.map(peer => this.syncWithPeer(peer));
    await Promise.all(syncPromises);
  }

  /**
   * Synchronize with a specific peer
   */
  async syncWithPeer(peerId: PeerId): Promise<boolean> {
    const peerIdStr = peerId.toString();
    const syncId = `${peerIdStr}-${Date.now()}`;
    
    return new Promise<boolean>((resolve) => {
      this.pendingSyncs.set(syncId, resolve);
      
      // Set a timeout for the sync operation
      const timeout = setTimeout(() => {
        this.pendingSyncs.delete(syncId);
        resolve(false);
      }, 30000); // 30 second timeout

      // Start sync process
      this.initiateSync(peerId, syncId)
        .then(() => clearTimeout(timeout))
        .catch(error => {
          console.error(`Sync with ${peerIdStr} failed:`, error);
          clearTimeout(timeout);
          this.pendingSyncs.delete(syncId);
          resolve(false);
        });
    });
  }

  /**
   * Initiate synchronization with a peer
   */
  private async initiateSync(peerId: PeerId, syncId: string): Promise<void> {
    // Create a sync request for each data type
    const requests: Promise<void>[] = [];
    
    for (const [dataType, store] of this.dataStores.entries()) {
      const request = this.sendSyncRequest(peerId, dataType, syncId);
      requests.push(request);
    }
    
    await Promise.all(requests);
  }

  /**
   * Send a sync request to a peer
   */
  private async sendSyncRequest(
    peerId: PeerId,
    dataType: string,
    syncId: string
  ): Promise<void> {
    const peerState = this.getPeerState(peerId.toString());
    const request: SyncMessage<SyncRequestPayload> = {
      id: uuidv4(),
      from: this.node.peerId,
      to: peerId,
      type: 'sync-request',
      timestamp: Date.now(),
      payload: {
        dataType,
        dataId: '*', // Request all data of this type
        state: Object.fromEntries(peerState.entries()),
        filter: {
          since: 0, // Get all updates
        },
      },
    };

    await this.sendMessage(peerId, request);
  }

  /**
   * Handle an incoming sync message
   */
  private async handleMessage(message: SyncMessage): Promise<void> {
    try {
      // Verify message signature if present
      if (message.signature) {
        // TODO: Verify signature
      }

      // Route to appropriate handler based on message type
      if (isSyncRequestMessage(message)) {
        await this.handleSyncRequest(message);
      } else if (isSyncResponseMessage(message)) {
        await this.handleSyncResponse(message);
      } else if (isUpdateMessage(message)) {
        await this.handleUpdate(message);
      } else if (isAckMessage(message)) {
        await this.handleAck(message);
      } else if (isErrorMessage(message)) {
        await this.handleError(message);
      } else {
        console.warn('Unknown message type:', message);
      }
    } catch (error) {
      console.error('Error handling message:', error);
      
      // Send error response if we can
      if (message.from && message.id) {
        await this.sendError(message.from, 'PROCESSING_ERROR', 'Failed to process message', {
          messageId: message.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  /**
   * Handle a sync request from a peer
   */
  private async handleSyncRequest(message: SyncMessage<SyncRequestPayload>): Promise<void> {
    const { dataType, dataId, state, filter } = message.payload;
    const store = this.dataStores.get(dataType);
    
    if (!store) {
      await this.sendError(message.from, 'UNKNOWN_DATA_TYPE', `Unknown data type: ${dataType}`, {
        messageId: message.id,
      });
      return;
    }

    // Update our view of the peer's state
    this.updatePeerState(message.from.toString(), state);

    // Collect updates that the peer doesn't have
    const updates: Array<{ id: string; data: unknown; cid: string }> = [];
    
    if (dataId === '*') {
      // Return all data of this type
      for (const [id, crdt] of store.entries()) {
        const cid = await crdt.getCID();
        updates.push({ id, data: crdt.getState(), cid: cid.toString() });
      }
    } else {
      // Return specific data
      const crdt = store.get(dataId);
      if (crdt) {
        const cid = await crdt.getCID();
        updates.push({ id: dataId, data: crdt.getState(), cid: cid.toString() });
      }
    }

    // Send response
    const response: SyncMessage<SyncResponsePayload> = {
      id: uuidv4(),
      from: this.node.peerId,
      to: message.from,
      type: 'sync-response',
      timestamp: Date.now(),
      payload: {
        dataType,
        dataId,
        data: updates,
        cid: '', // Will be set by sendMessage
        state: this.getLocalState(),
      },
    };

    await this.sendMessage(message.from, response);
  }

  /**
   * Handle a sync response from a peer
   */
  private async handleSyncResponse(message: SyncMessage<SyncResponsePayload>): Promise<void> {
    const { dataType, dataId, data, state } = message.payload;
    const store = this.dataStores.get(dataType);
    
    if (!store) {
      console.warn(`Received sync response for unknown data type: ${dataType}`);
      return;
    }

    // Update our view of the peer's state
    this.updatePeerState(message.from.toString(), state);

    // Process the received data
    const updates = Array.isArray(data) ? data : [data];
    
    for (const update of updates) {
      const { id, data: updateData, cid } = update;
      let crdt = store.get(id);
      
      if (!crdt) {
        // Create new CRDT for this data
        // TODO: Determine the appropriate CRDT type based on dataType
        crdt = new LWWRegister<unknown>(updateData);
        store.set(id, crdt);
      } else {
        // Merge with existing CRDT
        // This is a simplified example - in practice, you'd need to handle
        // different CRDT types and merging strategies
        if (crdt instanceof LWWRegister) {
          const remoteCrdt = new LWWRegister(updateData);
          crdt.merge(remoteCrdt);
        } else if (crdt instanceof LWWMap) {
          const remoteCrdt = new LWWMap(updateData);
          crdt.merge(remoteCrdt);
        }
      }

      // Notify listeners
      const handler = this.handlers.get(dataType);
      if (handler) {
        await handler(updateData, message.from);
      }
    }

    // Acknowledge receipt
    await this.sendAck(message.from, message.id, true);
  }

  /**
   * Handle an update from a peer
   */
  private async handleUpdate(message: SyncMessage<UpdatePayload>): Promise<void> {
    const { dataType, dataId, data, cid, prevCid, dependencies } = message.payload;
    const store = this.dataStores.get(dataType);
    
    if (!store) {
      await this.sendError(message.from, 'UNKNOWN_DATA_TYPE', `Unknown data type: ${dataType}`, {
        messageId: message.id,
      });
      return;
    }

    // Verify dependencies if provided
    if (dependencies && dependencies.length > 0) {
      // TODO: Verify that we have all dependencies
      // This is a simplified example - in practice, you'd want to request
      // any missing dependencies before applying the update
    }

    // Apply the update
    let crdt = store.get(dataId);
    
    if (!crdt) {
      // Create new CRDT for this data
      // TODO: Determine the appropriate CRDT type based on dataType
      crdt = new LWWRegister<unknown>(data);
      store.set(dataId, crdt);
    } else {
      // Merge with existing CRDT
      // This is a simplified example - in practice, you'd need to handle
      // different CRDT types and merging strategies
      if (crdt instanceof LWWRegister) {
        const remoteCrdt = new LWWRegister(data);
        crdt.merge(remoteCrdt);
      } else if (crdt instanceof LWWMap) {
        const remoteCrdt = new LWWMap(data);
        crdt.merge(remoteCrdt);
      }
    }

    // Update our state
    this.updateLocalState(dataType, dataId, cid);

    // Notify listeners
    const handler = this.handlers.get(dataType);
    if (handler) {
      await handler(data, message.from);
    }

    // Acknowledge receipt
    await this.sendAck(message.from, message.id, true);
  }

  /**
   * Handle an acknowledgment from a peer
   */
  private async handleAck(message: SyncMessage<AckPayload>): Promise<void> {
    const { messageId, success, error } = message.payload;
    
    // Resolve any pending syncs waiting for this ack
    const resolve = this.pendingSyncs.get(messageId);
    if (resolve) {
      resolve(success);
      this.pendingSyncs.delete(messageId);
    }

    if (!success && error) {
      console.error(`Received error from ${message.from}:`, error);
    }
  }

  /**
   * Handle an error from a peer
   */
  private async handleError(message: SyncMessage<ErrorPayload>): Promise<void> {
    const { code, message: errorMessage, details } = message.payload;
    console.error(`Error from ${message.from}: [${code}] ${errorMessage}`, details);
    
    // Resolve any pending syncs with error
    const resolve = this.pendingSyncs.get(message.id);
    if (resolve) {
      resolve(false);
      this.pendingSyncs.delete(message.id);
    }
  }

  /**
   * Send an acknowledgment to a peer
   */
  private async sendAck(to: PeerId, messageId: string, success: boolean, error?: { code: string; message: string }): Promise<void> {
    const ack: SyncMessage<AckPayload> = {
      id: uuidv4(),
      from: this.node.peerId,
      to,
      type: 'ack',
      timestamp: Date.now(),
      payload: {
        messageId,
        success,
        error,
      },
    };

    await this.sendMessage(to, ack);
  }

  /**
   * Send an error to a peer
   */
  private async sendError(to: PeerId, code: string, message: string, details?: unknown): Promise<void> {
    const error: SyncMessage<ErrorPayload> = {
      id: uuidv4(),
      from: this.node.peerId,
      to,
      type: 'error',
      timestamp: Date.now(),
      payload: {
        code,
        message,
        details,
      },
    };

    await this.sendMessage(to, error);
  }

  /**
   * Send a message to a peer
   */
  private async sendMessage(to: PeerId, message: SyncMessage): Promise<void> {
    try {
      const stream = await this.node.dialProtocol(to, this.protocol);
      await this.writeStream(stream, JSON.stringify(message));
      await stream.close();
    } catch (error) {
      console.error(`Failed to send message to ${to}:`, error);
      throw error;
    }
  }

  /**
   * Read data from a stream
   */
  private async readStream(stream: any): Promise<Uint8Array> {
    // This is a simplified example - in practice, you'd want to handle
    // backpressure and large messages
    const chunks: Uint8Array[] = [];
    
    for await (const chunk of stream.source) {
      chunks.push(chunk);
    }
    
    return new Uint8Array(chunks.reduce((acc, chunk) => {
      const newAcc = new Uint8Array(acc.length + chunk.length);
      newAcc.set(acc);
      newAcc.set(chunk, acc.length);
      return newAcc;
    }, new Uint8Array(0)));
  }

  /**
   * Write data to a stream
   */
  private async writeStream(stream: any, data: string): Promise<void> {
    const source = (async function* () {
      yield new TextEncoder().encode(data);
    })();
    
    await stream.sink(source);
  }

  /**
   * Get the current state for a peer
   */
  private getPeerState(peerId: string): Map<string, string> {
    let peerState = this.peerStates.get(peerId);
    
    if (!peerState) {
      peerState = new Map();
      this.peerStates.set(peerId, peerState);
    }
    
    return peerState;
  }

  /**
   * Update the state for a peer
   */
  private updatePeerState(peerId: string, state: Record<string, string>): void {
    const peerState = this.getPeerState(peerId);
    
    for (const [key, value] of Object.entries(state)) {
      peerState.set(key, value);
    }
  }

  /**
   * Get the local state
   */
  private getLocalState(): Record<string, string> {
    const state: Record<string, string> = {};
    
    for (const [dataType, store] of this.dataStores.entries()) {
      for (const [id, crdt] of store.entries()) {
        const key = `${dataType}:${id}`;
        const cid = crdt.getCID();
        state[key] = cid.toString();
      }
    }
    
    return state;
  }

  /**
   * Update the local state
   */
  private updateLocalState(dataType: string, dataId: string, cid: string): void {
    const key = `${dataType}:${dataId}`;
    const peerState = this.getPeerState(this.node.peerId.toString());
    peerState.set(key, cid);
  }
}
