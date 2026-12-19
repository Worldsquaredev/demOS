'use client';

import React, { useState, useEffect } from 'react';
import { 
  ProposalState, 
  ProposalRole,
  ProposalMetadata,
  validateStateTransition,
  getAvailableStateTransitions,
  checkProposalReadiness,
  updateProposalState,
  StateTransitionError
} from '../../lib/proposals/proposal-state-validation';
import { User } from '../../lib/proposals/p2p-collaboration.service';

interface ProposalStateManagerProps {
  proposal: ProposalMetadata;
  currentUser: User;
  onStateChange?: (updatedProposal: ProposalMetadata) => void;
  className?: string;
}

/**
 * Component for managing proposal state transitions
 * Displays current state, available transitions, and validation feedback
 */
export default function ProposalStateManager({
  proposal,
  currentUser,
  onStateChange,
  className = ''
}: ProposalStateManagerProps) {
  const [availableTransitions, setAvailableTransitions] = useState<ProposalState[]>([]);
  const [selectedState, setSelectedState] = useState<ProposalState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<{
    isReady: boolean;
    missingRequirements: string[];
  }>({ isReady: true, missingRequirements: [] });

  // Get user role in this proposal
  const getUserRole = (): ProposalRole | null => {
    if (proposal.owner.id === currentUser.id) {
      return ProposalRole.OWNER;
    }
    return proposal.collaborators.find(c => c.user.id === currentUser.id)?.role || null;
  };

  // Update available transitions when proposal or user changes
  useEffect(() => {
    setAvailableTransitions(getAvailableStateTransitions(proposal, currentUser));
    setReadiness(checkProposalReadiness(proposal));
    setSelectedState(null);
    setError(null);
  }, [proposal, currentUser]);

  // Handle state selection
  const handleStateSelect = (state: ProposalState) => {
    setSelectedState(state);
    setError(null);
  };

  // Handle state transition
  const handleTransition = () => {
    if (!selectedState) return;

    try {
      const updatedProposal = updateProposalState(proposal, selectedState, currentUser);
      setError(null);
      
      if (onStateChange) {
        onStateChange(updatedProposal);
      }
      
      // Reset selection after successful transition
      setSelectedState(null);
    } catch (err) {
      if (err instanceof StateTransitionError) {
        setError(err.message);
      } else {
        setError('An unexpected error occurred during state transition');
        console.error(err);
      }
    }
  };

  // Get state display name
  const getStateDisplayName = (state: ProposalState): string => {
    return state.charAt(0).toUpperCase() + state.slice(1).replace('_', ' ');
  };

  // Get state color class
  const getStateColorClass = (state: ProposalState): string => {
    switch (state) {
      case ProposalState.DRAFT:
        return 'bg-gray-200 text-gray-800';
      case ProposalState.SUBMITTED:
        return 'bg-blue-200 text-blue-800';
      case ProposalState.UNDER_REVIEW:
        return 'bg-yellow-200 text-yellow-800';
      case ProposalState.APPROVED:
        return 'bg-green-200 text-green-800';
      case ProposalState.REJECTED:
        return 'bg-red-200 text-red-800';
      case ProposalState.WITHDRAWN:
        return 'bg-purple-200 text-purple-800';
      case ProposalState.ARCHIVED:
        return 'bg-gray-300 text-gray-900';
      default:
        return 'bg-gray-200 text-gray-800';
    }
  };

  const userRole = getUserRole();

  return (
    <div className={`p-4 border rounded-lg shadow-sm ${className}`}>
      <div className="mb-4">
        <h3 className="text-lg font-medium">Proposal Status</h3>
        <div className="flex items-center mt-2">
          <span className={`px-3 py-1 rounded-full text-sm font-medium ${getStateColorClass(proposal.currentState)}`}>
            {getStateDisplayName(proposal.currentState)}
          </span>
          {userRole && (
            <span className="ml-2 text-sm text-gray-500">
              Your role: {userRole}
            </span>
          )}
        </div>
      </div>

      {!readiness.isReady && (
        <div className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-md">
          <h4 className="text-sm font-medium text-yellow-800">Missing Requirements</h4>
          <ul className="mt-1 text-sm text-yellow-700 list-disc list-inside">
            {readiness.missingRequirements.map((req, index) => (
              <li key={index}>{req}</li>
            ))}
          </ul>
        </div>
      )}

      {availableTransitions.length > 0 ? (
        <div className="mb-4">
          <h4 className="text-sm font-medium mb-2">Change Status</h4>
          <div className="flex flex-wrap gap-2">
            {availableTransitions.map((state) => (
              <button
                key={state}
                onClick={() => handleStateSelect(state)}
                className={`px-3 py-1 text-sm rounded-md border transition-colors ${
                  selectedState === state
                    ? 'bg-blue-100 border-blue-300'
                    : 'bg-white border-gray-300 hover:bg-gray-50'
                }`}
              >
                {getStateDisplayName(state)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-gray-500 mb-4">
          No state transitions available for your role.
        </p>
      )}

      {selectedState && (
        <div className="mb-4">
          <button
            onClick={handleTransition}
            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
          >
            Confirm Change to {getStateDisplayName(selectedState)}
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}
    </div>
  );
}
