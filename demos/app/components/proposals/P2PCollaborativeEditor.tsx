'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useP2PCollaboration } from '../../lib/proposals/use-p2p-collaboration';
import { User } from '../../lib/proposals/p2p-collaboration.service';
import { ProposalMetadata } from '../../lib/proposals/proposal-state-validation';
import ProposalStateManager from './ProposalStateManager';
import RichTextEditor from '../ui/rich-text-editor';

interface P2PCollaborativeEditorProps {
  proposalId: string;
  currentUser: User;
  initialProposal: ProposalMetadata;
  className?: string;
}

/**
 * A collaborative proposal editor component that uses P2P for real-time collaboration
 * Integrates rich text editing, state management, and real-time collaboration
 */
export default function P2PCollaborativeEditor({
  proposalId,
  currentUser,
  initialProposal,
  className = ''
}: P2PCollaborativeEditorProps) {
  const [proposal, setProposal] = useState<ProposalMetadata>(initialProposal);
  const [sections, setSections] = useState<{ id: string; title: string; content: string }[]>([]);
  const [selectedSection, setSelectedSection] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initialize P2P collaboration
  const {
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
    canEditSection
  } = useP2PCollaboration(proposalId, currentUser);

  // Connect to P2P collaboration service on mount
  useEffect(() => {
    const connectToP2P = async () => {
      const connected = await connect();
      if (!connected) {
        console.error('Failed to connect to P2P collaboration service');
      }
    };
    
    connectToP2P();
    
    // Clean up on unmount
    return () => {
      disconnect();
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [proposalId, currentUser]);

  // Initialize sections from proposal
  useEffect(() => {
    if (proposal) {
      // This is a simplified example - in a real app, sections would come from the proposal data
      const initialSections = [
        { id: 'intro', title: 'Introduction', content: '<p>Introduction content</p>' },
        { id: 'background', title: 'Background', content: '<p>Background content</p>' },
        { id: 'proposal', title: 'Proposal', content: '<p>Proposal details</p>' },
        { id: 'conclusion', title: 'Conclusion', content: '<p>Conclusion content</p>' }
      ];
      
      setSections(initialSections);
      
      // Select first section by default
      if (initialSections.length > 0 && !selectedSection) {
        setSelectedSection(initialSections[0].id);
      }
    }
  }, [proposal]);

  // Update content when receiving updates from peers
  useEffect(() => {
    if (contentUpdates.size > 0) {
      setSections(prevSections => {
        const newSections = [...prevSections];
        
        for (const [sectionId, update] of contentUpdates.entries()) {
          const sectionIndex = newSections.findIndex(s => s.id === sectionId);
          if (sectionIndex !== -1) {
            newSections[sectionIndex] = {
              ...newSections[sectionIndex],
              content: update.content
            };
          }
        }
        
        return newSections;
      });
    }
  }, [contentUpdates]);

  // Handle section selection
  const handleSectionSelect = async (sectionId: string) => {
    // If we have a previously selected section, unlock it
    if (selectedSection) {
      await unlockSection(selectedSection);
    }
    
    setSelectedSection(sectionId);
    
    // Try to lock the new section
    const locked = await lockSection(sectionId);
    if (!locked) {
      console.warn('Could not lock section, it may be locked by another user');
    }
  };

  // Handle content change
  const handleContentChange = (sectionId: string, content: string) => {
    // Update local state
    setSections(prevSections => {
      return prevSections.map(section => {
        if (section.id === sectionId) {
          return { ...section, content };
        }
        return section;
      });
    });
    
    // Update collaboration service
    updateContent(sectionId, content);
    
    // Set saving status
    setSaveStatus('saving');
    setIsSaving(true);
    
    // Clear previous timeout
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    
    // Simulate saving delay
    saveTimeoutRef.current = setTimeout(() => {
      setSaveStatus('saved');
      setIsSaving(false);
      
      // Reset status after a delay
      setTimeout(() => {
        setSaveStatus('idle');
      }, 2000);
    }, 1000);
  };

  // Handle cursor position change
  const handleCursorChange = (sectionId: string, position: { line: number; ch: number } | null) => {
    updateCursorPosition(sectionId, position);
  };

  // Handle proposal state change
  const handleProposalStateChange = (updatedProposal: ProposalMetadata) => {
    setProposal(updatedProposal);
    // In a real app, you would persist this change
  };

  // Get current section content
  const getCurrentSectionContent = () => {
    if (!selectedSection) return '';
    const section = sections.find(s => s.id === selectedSection);
    return section ? section.content : '';
  };

  // Check if current section is locked by another user
  const isCurrentSectionLockedByOther = () => {
    if (!selectedSection) return false;
    const lock = isSectionLocked(selectedSection);
    return lock !== null && lock.userId !== currentUser.id;
  };

  // Get lock owner name
  const getLockOwnerName = () => {
    if (!selectedSection) return '';
    const lock = isSectionLocked(selectedSection);
    if (!lock) return '';
    
    // Find user in active users
    const user = activeUsers.find(u => u.id === lock.userId);
    return user ? user.name : 'Another user';
  };

  return (
    <div className={`flex flex-col ${className}`}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-bold">{proposal.title}</h2>
        <div className="flex items-center">
          {isConnected ? (
            <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800">
              <span className="w-2 h-2 mr-1 bg-green-500 rounded-full"></span>
              Connected
            </span>
          ) : isConnecting ? (
            <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800">
              <span className="w-2 h-2 mr-1 bg-yellow-500 rounded-full"></span>
              Connecting...
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-800">
              <span className="w-2 h-2 mr-1 bg-red-500 rounded-full"></span>
              Disconnected
            </span>
          )}
          
          <div className="ml-4">
            <span className="text-sm text-gray-500 mr-2">Active users:</span>
            <span className="text-sm font-medium">{activeUsers.length}</span>
            {activeUsers.length > 0 && (
              <div className="flex -space-x-2 ml-2">
                {activeUsers.slice(0, 3).map(user => (
                  <div 
                    key={user.id} 
                    className="w-6 h-6 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs border-2 border-white"
                    title={user.name}
                  >
                    {user.name.charAt(0).toUpperCase()}
                  </div>
                ))}
                {activeUsers.length > 3 && (
                  <div className="w-6 h-6 rounded-full bg-gray-300 flex items-center justify-center text-xs border-2 border-white">
                    +{activeUsers.length - 3}
                  </div>
                )}
              </div>
            )}
          </div>
          
          <div className="ml-4">
            {saveStatus === 'saving' && (
              <span className="text-sm text-yellow-600">Saving...</span>
            )}
            {saveStatus === 'saved' && (
              <span className="text-sm text-green-600">Saved</span>
            )}
            {saveStatus === 'error' && (
              <span className="text-sm text-red-600">Error saving</span>
            )}
          </div>
        </div>
      </div>
      
      <div className="grid grid-cols-4 gap-4">
        <div className="col-span-1">
          <div className="border rounded-lg overflow-hidden">
            <div className="bg-gray-100 px-4 py-2 border-b">
              <h3 className="font-medium">Sections</h3>
            </div>
            <ul className="divide-y">
              {sections.map(section => {
                const isLocked = isSectionLocked(section.id);
                const isSelected = selectedSection === section.id;
                
                return (
                  <li key={section.id}>
                    <button
                      onClick={() => handleSectionSelect(section.id)}
                      className={`w-full px-4 py-2 text-left flex items-center justify-between ${
                        isSelected ? 'bg-blue-50' : 'hover:bg-gray-50'
                      }`}
                      disabled={isLocked !== null && isLocked.userId !== currentUser.id}
                    >
                      <span>{section.title}</span>
                      {isLocked && (
                        <span 
                          className="ml-2 inline-block w-4 h-4"
                          title={`Locked by ${isLocked.userName}`}
                        >
                          🔒
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          
          <div className="mt-4">
            <ProposalStateManager 
              proposal={proposal}
              currentUser={currentUser}
              onStateChange={handleProposalStateChange}
              className="w-full"
            />
          </div>
        </div>
        
        <div className="col-span-3">
          {selectedSection ? (
            isCurrentSectionLockedByOther() ? (
              <div className="border rounded-lg p-6 bg-gray-50 flex flex-col items-center justify-center h-full">
                <div className="text-6xl mb-4">🔒</div>
                <h3 className="text-xl font-medium mb-2">This section is locked</h3>
                <p className="text-gray-600">
                  {getLockOwnerName()} is currently editing this section.
                </p>
              </div>
            ) : (
              <div className="border rounded-lg overflow-hidden">
                <div className="bg-gray-100 px-4 py-2 border-b flex justify-between items-center">
                  <h3 className="font-medium">
                    {sections.find(s => s.id === selectedSection)?.title}
                  </h3>
                  <div>
                    {cursorPositions.size > 0 && (
                      <div className="flex items-center">
                        <span className="text-sm text-gray-500 mr-2">Active cursors:</span>
                        <div className="flex -space-x-1">
                          {Array.from(cursorPositions.values())
                            .filter(pos => pos.sectionId === selectedSection && pos.userId !== currentUser.id)
                            .slice(0, 3)
                            .map((pos, idx) => (
                              <div 
                                key={idx}
                                className="w-5 h-5 rounded-full bg-purple-500 flex items-center justify-center text-white text-xs border-2 border-white"
                                title={pos.userName}
                              >
                                {pos.userName.charAt(0).toUpperCase()}
                              </div>
                            ))
                          }
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className="p-4">
                  <RichTextEditor
                    content={getCurrentSectionContent()}
                    onChange={(content) => handleContentChange(selectedSection, content)}
                    onCursorChange={(position) => handleCursorChange(selectedSection, position)}
                    readOnly={!canEditSection(selectedSection)}
                  />
                </div>
              </div>
            )
          ) : (
            <div className="border rounded-lg p-6 bg-gray-50 flex flex-col items-center justify-center h-full">
              <p className="text-gray-600">Select a section to edit</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
