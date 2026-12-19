/**
 * Unit tests for P2PService pub/sub seam — libp2p is ESM-only, so the
 * dynamic imports are mocked; the gossipsub node is a test double.
 */
import { P2PService } from './P2PService';

const mockCreateLibp2p = jest.fn();

jest.mock('libp2p', () => ({
  createLibp2p: (...args: unknown[]) => mockCreateLibp2p(...args),
}), { virtual: true });
jest.mock('@libp2p/websockets', () => ({ webSockets: jest.fn(() => 'ws-transport') }), { virtual: true });
jest.mock('@chainsafe/libp2p-noise', () => ({ noise: jest.fn(() => 'noise') }), { virtual: true });
jest.mock('@chainsafe/libp2p-yamux', () => ({ yamux: jest.fn(() => 'yamux') }), { virtual: true });
jest.mock('@chainsafe/libp2p-gossipsub', () => ({ gossipsub: jest.fn(() => 'gossipsub-factory') }), { virtual: true });
jest.mock('@libp2p/bootstrap', () => ({ bootstrap: jest.fn((opts: unknown) => opts) }), { virtual: true });
jest.mock('@libp2p/identify', () => ({ identify: jest.fn(() => 'identify-service') }), { virtual: true });
jest.mock('@multiformats/multiaddr', () => ({ multiaddr: jest.fn((s: string) => s) }), { virtual: true });

function makeFakeNode() {
  const listeners = new Map<string, (evt: any) => void>();
  return {
    peerId: { toString: () => 'peer-test' },
    start: jest.fn(async () => {}),
    stop: jest.fn(async () => {}),
    dial: jest.fn(async () => ({})),
    getPeers: jest.fn(() => []),
    emitMessage(topic: string, data: Uint8Array) {
      listeners.get('message')?.({ detail: { topic, data } });
    },
    services: {
      pubsub: {
        subscribe: jest.fn(async (_topic: string) => {}),
        publish: jest.fn(async (_topic: string, _data: Uint8Array) => ({})),
        addEventListener: jest.fn((type: string, handler: (evt: any) => void) => {
          listeners.set(type, handler);
        }),
        removeEventListener: jest.fn((type: string) => {
          listeners.delete(type);
        }),
      },
    },
  };
}

describe('P2PService', () => {
  beforeEach(() => {
    P2PService.resetInstanceForTesting();
    mockCreateLibp2p.mockReset();
  });

  it('starts a real libp2p node and subscribes registered topics to gossipsub', async () => {
    const node = makeFakeNode();
    mockCreateLibp2p.mockResolvedValue(node);

    const service = P2PService.getInstance({ listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'] });
    const handler = jest.fn();
    await service.subscribe('topic/a', handler); // before start — queued
    await service.start();

    expect(node.services.pubsub.subscribe).toHaveBeenCalledWith('topic/a');
    expect(node.services.pubsub.addEventListener).toHaveBeenCalledWith('message', expect.any(Function));
  });

  it('dispatches incoming gossipsub messages to the matching topic handler', async () => {
    const node = makeFakeNode();
    mockCreateLibp2p.mockResolvedValue(node);

    const service = P2PService.getInstance({ listenAddresses: [] });
    const handlerA = jest.fn();
    const handlerB = jest.fn();
    await service.subscribe('topic/a', handlerA);
    await service.subscribe('topic/b', handlerB);
    await service.start();

    const payload = new TextEncoder().encode('hello');
    node.emitMessage('topic/a', payload);

    expect(handlerA).toHaveBeenCalledWith(payload);
    expect(handlerB).not.toHaveBeenCalled();
  });

  it('publishes bytes to gossipsub and dials peers', async () => {
    const node = makeFakeNode();
    mockCreateLibp2p.mockResolvedValue(node);

    const service = P2PService.getInstance({ listenAddresses: [] });
    await service.start();

    const payload = new TextEncoder().encode('data');
    await service.publish('topic/a', payload);
    expect(node.services.pubsub.publish).toHaveBeenCalledWith('topic/a', payload);

    await service.connectToPeer('/ip4/127.0.0.1/tcp/4001/ws/p2p/peer-x');
    expect(node.dial).toHaveBeenCalled();
  });

  it('stops the node and removes the message listener', async () => {
    const node = makeFakeNode();
    mockCreateLibp2p.mockResolvedValue(node);

    const service = P2PService.getInstance({ listenAddresses: [] });
    await service.start();
    await service.stop();

    expect(node.services.pubsub.removeEventListener).toHaveBeenCalledWith('message', expect.any(Function));
    expect(node.stop).toHaveBeenCalled();
  });
});
