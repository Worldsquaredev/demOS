'use client';

import { useEffect, useRef, useCallback } from 'react';
import { useSession } from 'next-auth/react';

type EventHandler<T = any> = (data: T) => void;

interface EventSubscriptionOptions {
  enabled?: boolean;
}

export function useEventSubscription<T = any>(
  channel: string,
  eventType: string,
  handler: EventHandler<T>,
  options: EventSubscriptionOptions = { enabled: true }
) {
  const { data: session } = useSession();
  const eventSourceRef = useRef<EventSource | null>(null);
  const handlerRef = useRef<EventHandler<T>>(handler);
  const reconnectAttempts = useRef(0);
  const maxReconnectAttempts = 5;
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout>>();

  // Update handler ref if handler changes
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  const connect = useCallback(() => {
    if (!options.enabled || !session?.user?.id) return;
    
    // Close existing connection if any
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    // Create a new EventSource connection
    const eventSource = new EventSource(
      `/api/events?channel=${encodeURIComponent(channel)}`,
      { withCredentials: true }
    );

    eventSource.onopen = () => {
      console.log(`Connected to event channel: ${channel}`);
      reconnectAttempts.current = 0; // Reset reconnect attempts on successful connection
    };

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        // Only call the handler if the event type matches or if no specific type was provided
        if (!eventType || data.type === eventType) {
          handlerRef.current(data);
        }
      } catch (error) {
        console.error('Error processing event:', error);
      }
    };

    eventSource.onerror = (error) => {
      console.error('EventSource error:', error);
      eventSource.close();
      
      // Attempt to reconnect with exponential backoff
      if (reconnectAttempts.current < maxReconnectAttempts) {
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts.current), 30000);
        reconnectAttempts.current++;
        
        reconnectTimeoutRef.current = setTimeout(() => {
          console.log(`Reconnecting (attempt ${reconnectAttempts.current})...`);
          connect();
        }, delay);
      } else {
        console.error('Max reconnection attempts reached');
      }
    };

    eventSourceRef.current = eventSource;

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, [channel, eventType, options.enabled, session?.user?.id]);

  // Connect on mount and when dependencies change
  useEffect(() => {
    if (options.enabled) {
      connect();
    }

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, [connect, options.enabled]);

  // Publish an event
  const publish = useCallback(
    async (data: any) => {
      if (!session?.user?.id) {
        console.error('Cannot publish event: Not authenticated');
        return false;
      }

      try {
        const response = await fetch('/api/events', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            channel,
            data: {
              ...data,
              type: eventType,
              userId: session.user.id,
            },
          }),
        });

        if (!response.ok) {
          throw new Error('Failed to publish event');
        }

        return true;
      } catch (error) {
        console.error('Error publishing event:', error);
        return false;
      }
    },
    [channel, eventType, session?.user?.id]
  );

  return { publish };
}
