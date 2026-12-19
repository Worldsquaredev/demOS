'use client';

import { useState, useEffect, useRef } from 'react';
import { 
  P2PCollaborationService, 
  User, 
  ActiveUser,
  SectionLock,
  ContentUpdate,
  CursorPosition
} from './p2p-collaboration.service';

/**
 * React hook for using the P2P-based real-time collaboration service
 * 
 * This hook provides a React-friendly interface to the P2PCollaborationService,
 * managing state updates and event subscriptions.
 */
export function useP2PCollaboration(proposalId: string, currentUser: User | null) {
  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [sectionLocks, setSectionLocks] = useState<SectionLock[]>([]);
  const [contentUpdates, setContentUpdates] = useState<Map<string, ContentUpdate>>(new Map());
  const [cursorPositions, setCursorPositions] = useState<Map<string, CursorPosition>>(new Map());
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  
  const serviceRef = useRef<P2PCollaborationService | null>(null);
  
  // Initialize service when proposalId or currentUser changes
  useEffect(() => {
    if (!proposalId || !currentUser) return;
    
    // Create new service instance
    serviceRef.current = P2PCollaborationService.getInstance(proposalId, currentUser);
    
    return () => {
      // Clean up service on unmount or when dependencies change
      if (serviceRef.current) {
        serviceRef.current.disconnect();
        serviceRef.current = null;
      }
    };
  }, [proposalId, currentUser?.id]);
  
  // Connect to the collaboration service
  const connect = async (): Promise<boolean> => {
    if (!serviceRef.current || !currentUser) return false;
    
    setIsConnecting(true);
    
    try {
      const connected = await serviceRef.current.connect();
      setIsConnected(connected);
      return connected;
    } catch (error) {
      console.error('Failed to connect to P2P collaboration service:', error);
      setIsConnected(false);
      return false;
    } finally {
      setIsConnecting(false);
    }
  };
  
  // Disconnect from the collaboration service
  const disconnect = () => {
    if (serviceRef.current) {
      serviceRef.current.disconnect();
      setIsConnected(false);
    }
  };
  
  // Set up event listeners when service is available
  useEffect(() => {
    const service = serviceRef.current;
    if (!service) return;
    
    // Update connection status
    const { isConnected: connected, isConnecting: connecting } = service.getConnectionStatus();
    setIsConnected(connected);
    setIsConnecting(connecting);
    
    // Set up event listeners
    const unsubscribeUsers = service.on('users', (users: ActiveUser[]) => {
      setActiveUsers(users);
    });
    
    const unsubscribeLocks = service.on('section_locks', (locks: SectionLock[]) => {
      setSectionLocks(locks);
    });
    
    const unsubscribeContent = service.on('content_update', (update: ContentUpdate) => {
      setContentUpdates(prev => {
        const newMap = new Map(prev);
        newMap.set(update.sectionId, update);
        return newMap;
      });
    });
    
    const unsubscribeCursor = service.on('cursor_position', (position: CursorPosition) => {
      setCursorPositions(prev => {
        const newMap = new Map(prev);
        const key = `${position.userId}-${position.sectionId}`;
        newMap.set(key, position);
        return newMap;
      });
    });
    
    // Initialize state with current values
    setActiveUsers(service.getActiveUsers());
    setSectionLocks(service.getSectionLocks());
    setContentUpdates(service.getContentUpdates());
    setCursorPositions(service.getCursorPositions());
    
    // Clean up listeners
    return () => {
      unsubscribeUsers();
      unsubscribeLocks();
      unsubscribeContent();
      unsubscribeCursor();
    };
  }, [serviceRef.current]);
  
  // Update content
  const updateContent = (sectionId: string, content: string) => {
    if (serviceRef.current && isConnected) {
      serviceRef.current.updateContent(sectionId, content);
    }
  };
  
  // Update cursor position
  const updateCursorPosition = (sectionId: string, position: { line: number; ch: number } | null) => {
    if (serviceRef.current && isConnected) {
      serviceRef.current.updateCursorPosition(sectionId, position);
    }
  };
  
  // Lock section
  const lockSection = async (sectionId: string): Promise<boolean> => {
    if (serviceRef.current && isConnected) {
      return await serviceRef.current.lockSection(sectionId);
    }
    return false;
  };
  
  // Unlock section
  const unlockSection = async (sectionId: string): Promise<boolean> => {
    if (serviceRef.current && isConnected) {
      return await serviceRef.current.unlockSection(sectionId);
    }
    return false;
  };
  
  // Check if section is locked
  const isSectionLocked = (sectionId: string): SectionLock | null => {
    if (serviceRef.current) {
      return serviceRef.current.isSectionLocked(sectionId);
    }
    return null;
  };
  
  // Check if current user can edit section
  const canEditSection = (sectionId: string): boolean => {
    if (serviceRef.current) {
      return serviceRef.current.canEditSection(sectionId);
    }
    return true;
  };
  
  return {
    activeUsers,
    sectionLocks,
    contentUpdates,
    cursorPositions,
    isConnected,
    isConnecting,
    connect,
    disconnect,
    updateContent,
    updateCursorPosition,
    lockSection,
    unlockSection,
    isSectionLocked,
    canEditSection,
  };
}
