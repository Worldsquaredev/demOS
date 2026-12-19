/**
 * P2P Service for demOS
 *
 * Real libp2p gossipsub transport. Topic subscribe/publish are backed by
 * actual gossipsub; subscribe registers per-topic message handlers.
 *
 * Browser builds cannot open listen sockets — listenAddresses are only
 * honoured where a listen-capable runtime exists (Node.js, Electron main).
 * In-browser instances reach peers by dialling bootstrapPeers / connectToPeer.
 */

import type { Libp2p, PubSub } from '@libp2p/interface';
import type { PeerId } from '@libp2p/interface';

// The installed libp2p/gossipsub/multiaddr packages resolve different
// @libp2p/interface versions; keep the node loosely typed to avoid
// cross-version invariance errors.
type AnyLibp2p = Libp2p<Record<string, unknown>>;

interface P2PServiceOptions {
  listenAddresses: string[];
  bootstrapPeers?: string[];
}

type MessageHandler = (data: Uint8Array) => void;

interface GossipsubMessageEvent {
  detail: { topic: string; data: Uint8Array };
}

export class P2PService {
  private static instance: P2PService | null = null;
  private options: P2PServiceOptions;
  private libp2p: AnyLibp2p | null = null;
  private starting: Promise<void> | null = null;
  private handlers: Map<string, Set<MessageHandler>> = new Map();
  private pubsubListener: ((evt: GossipsubMessageEvent) => void) | null = null;

  private constructor(options: P2PServiceOptions) {
    this.options = options;
  }

  /**
   * Shorthand used by callers (P2PContext) — exposes peerId like the old mock.
   */
  public get node(): { peerId: PeerId } {
    if (!this.libp2p) {
      throw new Error('P2P service not started — call start() first');
    }
    return { peerId: this.libp2p.peerId };
  }

  /**
   * Get singleton instance of P2PService
   */
  public static getInstance(options: P2PServiceOptions): P2PService {
    if (!P2PService.instance) {
      P2PService.instance = new P2PService(options);
    }
    return P2PService.instance;
  }

  /**
   * For tests: reset the singleton so a fresh instance can be created.
   */
  public static resetInstanceForTesting(): void {
    P2PService.instance = null;
  }

  /**
   * Build the libp2p node. Dynamic imports keep the ESM-only libp2p
   * packages out of the server/bundle-critical require path.
   */
  private async createNode(): Promise<AnyLibp2p> {
    const [{ createLibp2p }, { webSockets }, { noise }, { yamux }, { gossipsub }, { bootstrap }, { identify }] =
      await Promise.all([
        import('libp2p'),
        import('@libp2p/websockets'),
        import('@chainsafe/libp2p-noise'),
        import('@chainsafe/libp2p-yamux'),
        import('@chainsafe/libp2p-gossipsub'),
        import('@libp2p/bootstrap'),
        import('@libp2p/identify'),
      ]);

    const isBrowser = typeof window !== 'undefined';
    const listen = isBrowser ? [] : this.options.listenAddresses;
    const bootstrapPeers = this.options.bootstrapPeers ?? [];

    return createLibp2p({
      addresses: { listen },
      transports: [webSockets()],
      connectionEncrypters: [noise()],
      streamMuxers: [yamux()],
      services: { pubsub: gossipsub() as any, identify: identify() as any },
      ...(bootstrapPeers.length > 0
        ? { peerDiscovery: [bootstrap({ list: bootstrapPeers })] }
        : {}),
    }) as unknown as Promise<AnyLibp2p>;
  }

  /**
   * Start the P2P service
   */
  public async start(): Promise<void> {
    if (this.libp2p) return;
    if (this.starting) return this.starting;

    this.starting = (async () => {
      const node = await this.createNode();
      await node.start();
      this.libp2p = node;

      // Single gossipsub message listener; dispatch to per-topic handlers.
      const pubsub = node.services.pubsub as PubSub;
      this.pubsubListener = (evt: GossipsubMessageEvent) => {
        const { topic, data } = evt.detail;
        const topicHandlers = this.handlers.get(topic);
        if (!topicHandlers) return;
        for (const handler of topicHandlers) {
          try {
            handler(data);
          } catch (error) {
            console.error(`Error in handler for topic ${topic}:`, error);
          }
        }
      };
      (pubsub as unknown as { addEventListener: (t: string, h: (e: GossipsubMessageEvent) => void) => void })
        .addEventListener('message', this.pubsubListener);

      // Subscribe gossipsub to every topic with registered handlers.
      for (const topic of this.handlers.keys()) {
        await pubsub.subscribe(topic);
      }
    })();

    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  /**
   * Stop the P2P service
   */
  public async stop(): Promise<void> {
    if (this.starting) await this.starting;
    if (!this.libp2p) return;

    const pubsub = this.libp2p.services.pubsub as unknown as {
      removeEventListener: (t: string, h: (e: GossipsubMessageEvent) => void) => void;
    };
    if (this.pubsubListener) {
      pubsub.removeEventListener('message', this.pubsubListener);
      this.pubsubListener = null;
    }
    await this.libp2p.stop();
    this.libp2p = null;
  }

  /**
   * Connect to a peer using multiaddr
   */
  public async connectToPeer(multiaddrStr: string): Promise<void> {
    if (!this.libp2p) throw new Error('P2P service not started');
    const { multiaddr } = await import('@multiformats/multiaddr');
    await this.libp2p.dial(multiaddr(multiaddrStr) as any);
  }

  /**
   * Get list of connected peers
   */
  public async getPeers(): Promise<string[]> {
    if (!this.libp2p) return [];
    return this.libp2p.getPeers().map(p => p.toString());
  }

  /**
   * Publish data to a topic
   */
  public async publish(topic: string, data: Uint8Array): Promise<void> {
    if (!this.libp2p) throw new Error('P2P service not started');
    const pubsub = this.libp2p.services.pubsub as PubSub;
    await pubsub.publish(topic, data);
  }

  /**
   * Subscribe to a topic — registers the handler so incoming gossipsub
   * messages for this topic are dispatched to it.
   */
  public async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    let topicHandlers = this.handlers.get(topic);
    if (!topicHandlers) {
      topicHandlers = new Set();
      this.handlers.set(topic, topicHandlers);
    }
    topicHandlers.add(handler);

    if (this.libp2p) {
      const pubsub = this.libp2p.services.pubsub as PubSub;
      await pubsub.subscribe(topic);
    }
  }

  /**
   * Remove a previously-registered handler for a topic.
   */
  public unsubscribe(topic: string, handler: MessageHandler): void {
    this.handlers.get(topic)?.delete(handler);
  }
}
