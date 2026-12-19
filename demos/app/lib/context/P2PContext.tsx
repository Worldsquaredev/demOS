'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { P2PService } from '@/lib/p2p/P2PService';

type P2PContextType = {
  p2pService: P2PService | null;
  isConnected: boolean;
  peerId: string | null;
  peers: string[];
  connectToPeer: (multiaddr: string) => Promise<void>;
  publish: (topic: string, data: Uint8Array) => Promise<void>;
  subscribe: (topic: string, handler: (data: Uint8Array) => void) => Promise<void>;
};

const P2PContext = createContext<P2PContextType | undefined>(undefined);

export function P2PProvider({ children }: { children: ReactNode }) {
  const [p2pService, setP2PService] = useState<P2PService | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [peers, setPeers] = useState<string[]>([]);

  useEffect(() => {
    const initP2P = async () => {
      try {
        // Only initialize in browser environment
        if (typeof window === 'undefined') return;

        // Dynamic import to avoid SSR issues
        const { P2PService } = await import('@/lib/p2p/P2PService');
        const service = P2PService.getInstance({
          listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
        });

        await service.start();
        setP2PService(service);
        setPeerId(service.node.peerId.toString());
        setIsConnected(true);

        // Update peers list periodically
        const peerUpdateInterval = setInterval(async () => {
          const peerList = await service.getPeers();
          setPeers(peerList);
        }, 5000);

        return () => {
          clearInterval(peerUpdateInterval);
          service.stop().catch(console.error);
        };
      } catch (error) {
        console.error('Failed to initialize P2P service:', error);
        setIsConnected(false);
      }
    };


    initP2P();
  }, []);

  const connectToPeer = async (multiaddr: string) => {
    if (!p2pService) throw new Error('P2P service not initialized');
    await p2pService.connectToPeer(multiaddr);
  };

  const publish = async (topic: string, data: Uint8Array) => {
    if (!p2pService) throw new Error('P2P service not initialized');
    await p2pService.publish(topic, data);
  };

  const subscribe = async (topic: string, handler: (data: Uint8Array) => void) => {
    if (!p2pService) throw new Error('P2P service not initialized');
    await p2pService.subscribe(topic, handler);
  };

  return (
    <P2PContext.Provider
      value={{
        p2pService,
        isConnected,
        peerId,
        peers,
        connectToPeer,
        publish,
        subscribe,
      }}
    >
      {children}
    </P2PContext.Provider>
  );
}

export function useP2P() {
  const context = useContext(P2PContext);
  if (context === undefined) {
    throw new Error('useP2P must be used within a P2PProvider');
  }
  return context;
}
