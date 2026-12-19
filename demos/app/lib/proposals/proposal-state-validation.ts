import { User } from './p2p-collaboration.service';

/**
 * Proposal states in the lifecycle
 */
export enum ProposalState {
  DRAFT = 'draft',
  SUBMITTED = 'submitted',
  UNDER_REVIEW = 'under_review',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  WITHDRAWN = 'withdrawn',
  ARCHIVED = 'archived'
}

/**
 * Proposal state transition validation error
 */
export class StateTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StateTransitionError';
  }
}

/**
 * Proposal role types
 */
export enum ProposalRole {
  OWNER = 'owner',
  EDITOR = 'editor',
  REVIEWER = 'reviewer',
  VIEWER = 'viewer'
}

/**
 * Interface for proposal metadata
 */
export interface ProposalMetadata {
  id: string;
  title: string;
  currentState: ProposalState;
  owner: User;
  collaborators: { user: User; role: ProposalRole }[];
  createdAt: number;
  updatedAt: number;
  submittedAt?: number;
  reviewedAt?: number;
  completedAt?: number;
  requiredFields?: string[];
  completedFields?: string[];
}

/**
 * Valid state transitions map
 * Maps current state to array of valid next states
 */
const VALID_STATE_TRANSITIONS: Record<ProposalState, ProposalState[]> = {
  [ProposalState.DRAFT]: [
    ProposalState.SUBMITTED,
    ProposalState.WITHDRAWN,
    ProposalState.ARCHIVED
  ],
  [ProposalState.SUBMITTED]: [
    ProposalState.UNDER_REVIEW,
    ProposalState.WITHDRAWN,
    ProposalState.DRAFT,
    ProposalState.ARCHIVED
  ],
  [ProposalState.UNDER_REVIEW]: [
    ProposalState.APPROVED,
    ProposalState.REJECTED,
    ProposalState.DRAFT,
    ProposalState.ARCHIVED
  ],
  [ProposalState.APPROVED]: [
    ProposalState.ARCHIVED
  ],
  [ProposalState.REJECTED]: [
    ProposalState.DRAFT,
    ProposalState.ARCHIVED
  ],
  [ProposalState.WITHDRAWN]: [
    ProposalState.DRAFT,
    ProposalState.ARCHIVED
  ],
  [ProposalState.ARCHIVED]: [
    ProposalState.DRAFT
  ]
};

/**
 * Role permissions for state transitions
 * Maps from current state to next state with allowed roles
 */
const STATE_TRANSITION_PERMISSIONS: Record<ProposalState, Partial<Record<ProposalState, ProposalRole[]>>> = {
  [ProposalState.DRAFT]: {
    [ProposalState.SUBMITTED]: [ProposalRole.OWNER, ProposalRole.EDITOR],
    [ProposalState.WITHDRAWN]: [ProposalRole.OWNER],
    [ProposalState.ARCHIVED]: [ProposalRole.OWNER]
  },
  [ProposalState.SUBMITTED]: {
    [ProposalState.UNDER_REVIEW]: [ProposalRole.REVIEWER],
    [ProposalState.WITHDRAWN]: [ProposalRole.OWNER],
    [ProposalState.DRAFT]: [ProposalRole.OWNER, ProposalRole.EDITOR],
    [ProposalState.ARCHIVED]: [ProposalRole.OWNER]
  },
  [ProposalState.UNDER_REVIEW]: {
    [ProposalState.APPROVED]: [ProposalRole.REVIEWER],
    [ProposalState.REJECTED]: [ProposalRole.REVIEWER],
    [ProposalState.DRAFT]: [ProposalRole.OWNER, ProposalRole.REVIEWER],
    [ProposalState.ARCHIVED]: [ProposalRole.OWNER, ProposalRole.REVIEWER]
  },
  [ProposalState.APPROVED]: {
    [ProposalState.ARCHIVED]: [ProposalRole.OWNER, ProposalRole.REVIEWER]
  },
  [ProposalState.REJECTED]: {
    [ProposalState.DRAFT]: [ProposalRole.OWNER],
    [ProposalState.ARCHIVED]: [ProposalRole.OWNER]
  },
  [ProposalState.WITHDRAWN]: {
    [ProposalState.DRAFT]: [ProposalRole.OWNER],
    [ProposalState.ARCHIVED]: [ProposalRole.OWNER]
  },
  [ProposalState.ARCHIVED]: {
    [ProposalState.DRAFT]: [ProposalRole.OWNER]
  }
};

/**
 * State-specific validation requirements
 */
const STATE_REQUIREMENTS: Record<ProposalState, (proposal: ProposalMetadata) => boolean> = {
  [ProposalState.DRAFT]: () => true, // No specific requirements for draft
  [ProposalState.SUBMITTED]: (proposal) => {
    // Check if all required fields are completed
    if (!proposal.requiredFields || !proposal.completedFields) {
      return true; // If no required fields specified, allow submission
    }
    
    return proposal.requiredFields.every(field => 
      proposal.completedFields?.includes(field)
    );
  },
  [ProposalState.UNDER_REVIEW]: () => true,
  [ProposalState.APPROVED]: () => true,
  [ProposalState.REJECTED]: () => true,
  [ProposalState.WITHDRAWN]: () => true,
  [ProposalState.ARCHIVED]: () => true
};

/**
 * Validate a proposal state transition
 * 
 * @param proposal The proposal metadata
 * @param newState The target state to transition to
 * @param user The user attempting the transition
 * @returns true if transition is valid, throws StateTransitionError otherwise
 */
export function validateStateTransition(
  proposal: ProposalMetadata,
  newState: ProposalState,
  user: User
): boolean {
  const currentState = proposal.currentState;
  
  // Check if the transition is valid
  if (!VALID_STATE_TRANSITIONS[currentState].includes(newState)) {
    throw new StateTransitionError(
      `Invalid state transition from ${currentState} to ${newState}`
    );
  }
  
  // Check if user has permission for this transition
  const allowedRoles = STATE_TRANSITION_PERMISSIONS[currentState][newState];
  
  // Owner always has permission
  if (proposal.owner.id === user.id) {
    // Check state-specific requirements
    if (!STATE_REQUIREMENTS[newState](proposal)) {
      throw new StateTransitionError(
        `Proposal does not meet requirements for ${newState} state`
      );
    }
    return true;
  }
  
  // Check if user has a role with permission
  const userRole = proposal.collaborators.find(c => c.user.id === user.id)?.role;
  
  if (!userRole || !(allowedRoles ?? []).includes(userRole)) {
    throw new StateTransitionError(
      `User does not have permission to transition from ${currentState} to ${newState}`
    );
  }
  
  // Check state-specific requirements
  if (!STATE_REQUIREMENTS[newState](proposal)) {
    throw new StateTransitionError(
      `Proposal does not meet requirements for ${newState} state`
    );
  }
  
  return true;
}

/**
 * Get available state transitions for a proposal and user
 * 
 * @param proposal The proposal metadata
 * @param user The current user
 * @returns Array of valid states the proposal can transition to
 */
export function getAvailableStateTransitions(
  proposal: ProposalMetadata,
  user: User
): ProposalState[] {
  const currentState = proposal.currentState;
  const validTransitions = VALID_STATE_TRANSITIONS[currentState];
  
  // Owner can perform any valid transition
  if (proposal.owner.id === user.id) {
    return validTransitions.filter(state => 
      STATE_REQUIREMENTS[state](proposal)
    );
  }
  
  // Get user's role
  const userRole = proposal.collaborators.find(c => c.user.id === user.id)?.role;
  
  if (!userRole) {
    return []; // No transitions available
  }
  
  // Filter transitions by user role permissions
  return validTransitions.filter(nextState => {
    const allowedRoles = STATE_TRANSITION_PERMISSIONS[currentState][nextState];
    return (allowedRoles ?? []).includes(userRole) && STATE_REQUIREMENTS[nextState](proposal);
  });
}

/**
 * Check if a proposal is ready for submission
 * 
 * @param proposal The proposal metadata
 * @returns Object with readiness status and any missing requirements
 */
export function checkProposalReadiness(
  proposal: ProposalMetadata
): { isReady: boolean; missingRequirements: string[] } {
  if (!proposal.requiredFields || !proposal.completedFields) {
    return { isReady: true, missingRequirements: [] };
  }
  
  const missingRequirements = proposal.requiredFields.filter(
    field => !proposal.completedFields?.includes(field)
  );
  
  return {
    isReady: missingRequirements.length === 0,
    missingRequirements
  };
}

/**
 * Update proposal state with validation
 * 
 * @param proposal The proposal to update
 * @param newState The target state
 * @param user The user making the change
 * @returns Updated proposal with new state and timestamps
 */
export function updateProposalState(
  proposal: ProposalMetadata,
  newState: ProposalState,
  user: User
): ProposalMetadata {
  // Validate the transition
  validateStateTransition(proposal, newState, user);
  
  // Create updated proposal
  const updatedProposal = {
    ...proposal,
    currentState: newState,
    updatedAt: Date.now()
  };
  
  // Update state-specific timestamps
  switch (newState) {
    case ProposalState.SUBMITTED:
      updatedProposal.submittedAt = Date.now();
      break;
    case ProposalState.UNDER_REVIEW:
    case ProposalState.APPROVED:
    case ProposalState.REJECTED:
      updatedProposal.reviewedAt = Date.now();
      break;
    case ProposalState.ARCHIVED:
      updatedProposal.completedAt = Date.now();
      break;
  }
  
  return updatedProposal;
}
