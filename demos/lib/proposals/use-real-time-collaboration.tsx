import { useState, useEffect, useCallback } from 'react';
import realTimeCollaborationService, { 
  ActiveUser, 
  SectionLock,
  User,
  CollaborationUpdate
} from './real-time-collaboration.service';

type CollaborationState = {
  activeUsers: ActiveUser[];
  sectionLocks: SectionLock[];
  isConnected: boolean;
  isConnecting: boolean;
  contentUpdates: Map<string, CollaborationUpdate>;
  cursorPositions: Map<string, { userId: string; userName: string | null; position: { line: number; ch: number } | null }>;
};

export function useRealTimeCollaboration(proposalId: string, currentUser: User | null) {
  const [state, setState] = useState<CollaborationState>({
    activeUsers: [],
    sectionLocks: [],
    isConnected: false,
    isConnecting: false,
    contentUpdates: new Map(),
    cursorPositions: new Map(),
  });

  // Connect to the collaboration service
  const connect = useCallback(async () => {
    if (!proposalId || !currentUser) {
      return false;
    }

    setState(prev => ({ ...prev, isConnecting: true }));
    
    try {
      const connected = await realTimeCollaborationService.connect(proposalId, currentUser);
      
      if (connected) {
        setState(prev => ({
          ...prev,
          isConnected: true,
          isConnecting: false,
          activeUsers: realTimeCollaborationService.getActiveUsers(),
          sectionLocks: realTimeCollaborationService.getSectionLocks(),
        }));
      } else {
        setState(prev => ({ ...prev, isConnected: false, isConnecting: false }));
      }
      
      return connected;
    } catch (error) {
      console.error('Failed to connect to collaboration service:', error);
      setState(prev => ({ ...prev, isConnected: false, isConnecting: false }));
      return false;
    }
  }, [proposalId, currentUser]);

  // Disconnect from the collaboration service
  const disconnect = useCallback(() => {
    realTimeCollaborationService.disconnect();
    setState(prev => ({ 
      ...prev, 
      isConnected: false, 
      isConnecting: false,
      activeUsers: [],
      sectionLocks: [],
    }));
  }, []);

  // Update content in a section
  const updateContent = useCallback((sectionId: string, content: string) => {
    return realTimeCollaborationService.updateContent(sectionId, content);
  }, []);

  // Update cursor position
  const updateCursorPosition = useCallback((sectionId: string, position: { line: number; ch: number } | null) => {
    return realTimeCollaborationService.updateCursorPosition(sectionId, position);
  }, []);

  // Lock a section for editing
  const lockSection = useCallback(async (sectionId: string) => {
    return await realTimeCollaborationService.lockSection(sectionId);
  }, []);

  // Unlock a section
  const unlockSection = useCallback(async (sectionId: string) => {
    return await realTimeCollaborationService.unlockSection(sectionId);
  }, []);

  // Check if a section is locked
  const isSectionLocked = useCallback((sectionId: string) => {
    return realTimeCollaborationService.isSectionLocked(sectionId);
  }, []);

  // Check if current user can edit a section
  const canEditSection = useCallback((sectionId: string) => {
    return realTimeCollaborationService.canEditSection(sectionId);
  }, []);

  // Register user activity
  const registerActivity = useCallback(() => {
    realTimeCollaborationService.registerActivity();
  }, []);

  // Set up event listeners
  useEffect(() => {
    if (!proposalId || !currentUser) return;

    const handlePresenceUpdate = (users: ActiveUser[]) => {
      setState(prev => ({ ...prev, activeUsers: users }));
    };

    const handleLockUpdate = (locks: SectionLock[]) => {
      setState(prev => ({ ...prev, sectionLocks: locks }));
    };

    const handleContentUpdate = (update: CollaborationUpdate) => {
      if (!update.sectionId) return;
      
      setState(prev => {
        const newContentUpdates = new Map(prev.contentUpdates);
        newContentUpdates.set(update.sectionId, update);
        return { ...prev, contentUpdates: newContentUpdates };
      });
    };

    const handleCursorUpdate = (update: CollaborationUpdate) => {
      if (!update.sectionId || !update.userId) return;
      
      setState(prev => {
        const newCursorPositions = new Map(prev.cursorPositions);
        const key = `${update.userId}-${update.sectionId}`;
        
        newCursorPositions.set(key, {
          userId: update.userId,
          userName: update.userName,
          position: update.cursorPosition || null,
        });
        
        return { ...prev, cursorPositions: newCursorPositions };
      });
    };

    // Register event listeners
    realTimeCollaborationService.addEventListener('presence', handlePresenceUpdate);
    realTimeCollaborationService.addEventListener('lock', handleLockUpdate);
    realTimeCollaborationService.addEventListener('content', handleContentUpdate);
    realTimeCollaborationService.addEventListener('cursor', handleCursorUpdate);

    // Connect to the collaboration service
    connect();

    // Clean up event listeners on unmount
    return () => {
      realTimeCollaborationService.removeEventListener('presence', handlePresenceUpdate);
      realTimeCollaborationService.removeEventListener('lock', handleLockUpdate);
      realTimeCollaborationService.removeEventListener('content', handleContentUpdate);
      realTimeCollaborationService.removeEventListener('cursor', handleCursorUpdate);
      disconnect();
    };
  }, [proposalId, currentUser, connect, disconnect]);

  // Register activity on window events
  useEffect(() => {
    const handleActivity = () => {
      registerActivity();
    };

    // Register window events
    window.addEventListener('mousemove', handleActivity);
    window.addEventListener('keydown', handleActivity);
    window.addEventListener('click', handleActivity);
    window.addEventListener('scroll', handleActivity);
    window.addEventListener('focus', handleActivity);

    // Clean up event listeners on unmount
    return () => {
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('click', handleActivity);
      window.removeEventListener('scroll', handleActivity);
      window.removeEventListener('focus', handleActivity);
    };
  }, [registerActivity]);

  return {
    activeUsers: state.activeUsers,
    sectionLocks: state.sectionLocks,
    isConnected: state.isConnected,
    isConnecting: state.isConnecting,
    contentUpdates: state.contentUpdates,
    cursorPositions: state.cursorPositions,
    connect,
    disconnect,
    updateContent,
    updateCursorPosition,
    lockSection,
    unlockSection,
    isSectionLocked,
    canEditSection,
    registerActivity,
  };
}
