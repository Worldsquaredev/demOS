'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useP2P } from '@/lib/context/P2PContext';

export function useP2PSubscription<T = any>(
  topic: string,
  onMessage: (data: T) => void,
  enabled = true
) {
  const { subscribe, isConnected } = useP2P();
  const onMessageRef = useRef(onMessage);

  // Update the callback reference if it changes
  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (!enabled || !isConnected) return;

    const messageHandler = (data: Uint8Array) => {
      try {
        const message = JSON.parse(new TextDecoder().decode(data)) as T;
        onMessageRef.current(message);
      } catch (error) {
        console.error('Error parsing P2P message:', error);
      }
    };

    subscribe(topic, messageHandler).catch(console.error);

    return () => {
      // Cleanup if needed
    };
  }, [topic, subscribe, enabled, isConnected]);
}

export function useP2PPublish() {
  const { publish, isConnected } = useP2P();

  const publishMessage = useCallback(
    async <T = any>(topic: string, message: T) => {
      if (!isConnected) {
        console.warn('Cannot publish: P2P service not connected');
        return;
      }

      try {
        const data = new TextEncoder().encode(JSON.stringify(message));
        await publish(topic, data);
      } catch (error) {
        console.error('Error publishing message:', error);
        throw error;
      }
    },
    [publish, isConnected]
  );

  return { publish: publishMessage };
}

export function useP2PConnection() {
  const { isConnected, peerId, peers, connectToPeer } = useP2P();
  return { isConnected, peerId, peers, connectToPeer };
}
