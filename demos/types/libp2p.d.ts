// Type definitions for libp2p interfaces

declare module '@libp2p/interface/peer-id' {
  export interface PeerId {
    toString(): string;
    toB58String(): string;
    toBytes(): Uint8Array;
    equals(other: PeerId | Uint8Array | string): boolean;
  }

  export function createFromJSON(obj: { id: string; privKey?: string; pubKey?: string }): Promise<PeerId>;
  export function peerIdFromString(str: string): PeerId;
}

declare module '@libp2p/interface/pubsub' {
  import type { EventEmitter } from 'events';
  import type { PeerId } from '@libp2p/interface/peer-id';

  export interface PubSubMessage {
    from: PeerId;
    data: Uint8Array;
    topic: string;
    sequenceNumber?: Uint8Array;
    signature?: Uint8Array;
    key?: Uint8Array;
  }

  export interface PubSubEvents {
    'message': CustomEvent<PubSubMessage>;
    'subscription-change': CustomEvent<{ subscriptions: Array<{ topic: string; subscribe: boolean }> }>;
  }

  export interface PubSub extends EventEmitter<PubSubEvents> {
    start(): Promise<void>;
    stop(): Promise<void>;
    subscribe(topic: string): Promise<void>;
    unsubscribe(topic: string): Promise<void>;
    getSubscribers(topic: string): PeerId[];
    getTopics(): string[];
    publish(topic: string, data: Uint8Array): Promise<void>;
  }
}

declare module '@libp2p/interface/peer-info' {
  import type { PeerId } from '@libp2p/interface/peer-id';
  import type { Multiaddr } from '@multiformats/multiaddr';

  export interface PeerInfo {
    id: PeerId;
    multiaddrs: Multiaddr[];
    protocols: string[];
  }
}

declare module '@libp2p/interface/connection-manager' {
  export interface ConnectionManagerInit {
    maxConnections?: number;
    minConnections?: number;
    autoDial?: boolean;
  }
}

declare module '@libp2p/peer-discovery/events' {
  export interface PeerDiscoveryEvents {
    'peer': CustomEvent<{ id: PeerId; multiaddrs: Multiaddr[] }>;
  }
}

declare module '@libp2p/interface' {
  export interface Libp2pEvents {
    'peer:connect': CustomEvent<{ remotePeer: PeerId }>;
    'peer:disconnect': CustomEvent<{ remotePeer: PeerId }>;
    'peer:discovery': CustomEvent<{ id: PeerId }>;
  }
}

declare module '@chainsafe/libp2p-gossipsub' {
  import type { PubSub } from '@libp2p/interface/pubsub';
  
  export interface GossipsubOpts {
    allowPublishToZeroTopicPeers?: boolean;
    emitSelf?: boolean;
    fallbackToFloodsub?: boolean;
  }

  export function gossipsub(options?: GossipsubOpts): (components: any) => PubSub;
}

declare module '@libp2p/kad-dht' {
  export interface KadDHTInit {
    clientMode?: boolean;
    kBucketSize?: number;
  }

  export interface KadDHT {
    start(): Promise<void>;
    stop(): Promise<void>;
  }

  export function kadDHT(options?: KadDHTInit): (components: any) => KadDHT;
}
