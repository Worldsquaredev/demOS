import hybridStorage from '../../lib/hybrid-storage';
import { xpService } from './xp-service';
import { impactScoreService } from './impact-score.service';
import { ActivityType } from './gamification-utils';

// Re-export the ActivityType for other modules
export { ActivityType };

// Engagement thresholds in milliseconds
const ENGAGEMENT_THRESHOLDS = {
  MIN_VIEW_DURATION: 5000, // 5 seconds
  MEDIUM_VIEW_DURATION: 30000, // 30 seconds
  DEEP_VIEW_DURATION: 120000, // 2 minutes
  COMMENT_LENGTH_THRESHOLD: 50, // characters
  LONG_COMMENT_LENGTH: 200, // characters
} as const;

// Utility: Generate a CID for a given object (delegated to HybridStorage)
async function generateCID(data: any): Promise<string> {
  // HybridStorage will generate a CID when storing
  return '';
}

// Utility: Query HybridStorage for objects by type/author/proposal
async function queryObjects(type: string, filters: Record<string, any> = {}) {
  const results = await hybridStorage.query<any>(type, filters);
  return results;
}


// Cooldown periods in milliseconds
const COOLDOWNS = {
  VIEW: 5 * 60 * 1000, // 5 minutes
  COMMENT: 30 * 60 * 1000, // 30 minutes
  SIGN: 60 * 60 * 1000, // 1 hour
  CREATE: 2 * 60 * 60 * 1000, // 2 hours
} as const;

class ProposalXPService {
  // Store a view event as a signed object in HybridStorage
  async storeProposalView(userId: string, proposalId: string, duration: number, completed: boolean) {
    const viewObj = {
      type: 'proposalView',
      userId,
      proposalId,
      duration,
      completed,
      timestamp: Date.now(),
    };
    await hybridStorage.store(viewObj);
    return viewObj;
  }

  // Query for recent views
  async getRecentProposalView(userId: string, proposalId: string, since: number) {
    const allViews = await queryObjects('proposalView', { userId, proposalId });
    return allViews.find(v => v.data.timestamp >= since);
  }

  /**
   * Tracks when a user views a proposal and awards XP based on engagement
   * @param userId - The ID of the user viewing the proposal
   * @param proposalId - The ID of the proposal being viewed
   * @param duration - Duration of the view in milliseconds
   * @param completed - Whether the user completed viewing the proposal
   * @returns Object containing XP awarded and engagement level
   */
  async trackProposalView(
    userId: string,
    proposalId: string,
    duration: number = 0,
    completed: boolean = false
  ): Promise<{ xpAwarded: number; engagementLevel: 'minimal' | 'medium' | 'deep' }> {
    // Decentralized version: Store and query proposal views using HybridStorage
    const now = Date.now();
    const cooldownExpiry = now - COOLDOWNS.VIEW;
    const recentView = await this.getRecentProposalView(userId, proposalId, cooldownExpiry);

    let xpAwarded = 0;
    let engagementLevel: 'minimal' | 'medium' | 'deep' = 'minimal';
    let currentDuration = duration;
    let currentCompleted = completed;

    if (recentView) {
      currentDuration = Math.max(duration, recentView.data.duration || 0);
      currentCompleted = completed || recentView.data.completed;
      // Update the stored view
      await this.storeProposalView(userId, proposalId, currentDuration, currentCompleted);
      // Only award XP if this is a new completion or significant duration increase
      if ((completed && !recentView.data.completed) || 
          (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION && 
           recentView.data.duration < ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION)) {
        if (currentDuration >= ENGAGEMENT_THRESHOLDS.DEEP_VIEW_DURATION) {
          engagementLevel = 'deep';
          // TODO: Replace xpService.awardXP with decentralized XP log via HybridStorage
        } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION) {
          engagementLevel = 'medium';
        } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
          engagementLevel = 'minimal';
        }
        // TODO: Store XP event as signed object in HybridStorage
        // TODO: Update impact score via decentralized method
      }
    } else {
      await this.storeProposalView(userId, proposalId, currentDuration, currentCompleted);
      if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
        engagementLevel = 'minimal';
        // TODO: Store XP event as signed object in HybridStorage
        // TODO: Update impact score via decentralized method
      }
    }
    return { xpAwarded, engagementLevel };
  }


  /**
   * Track when a user signs a proposal
   * @param userId - The ID of the user signing the proposal
   * @param proposalId - The ID of the proposal being signed
   */
  async trackProposalSign(userId: string, proposalId: string): Promise<void> {
    try {
      // Check if user has already signed this proposal
      const existingSigns = await queryObjects('proposalSignature', { userId, proposalId });
      const existingSign = existingSigns.length > 0 ? existingSigns[0] : null;

      // If user has already signed, don't award XP again
      if (existingSign) {
        return;
      }

      // Get the proposal details for the activity log
      const proposals = await queryObjects('proposal', { id: proposalId });
      const proposal = proposals.length > 0 ? proposals[0].data : null;
      
      // Award XP for signing the proposal
      await xpService.awardXP(userId, 'SIGNED_PROPOSAL', { 
        proposalId,
        proposalTitle: proposal?.title || 'Unknown Proposal',
        isAuthor: proposal?.authorId === userId
      });
      
      // Update impact score for the proposal
      await impactScoreService.updateProposalImpactScore(
        proposalId,
        'PROPOSAL_SIGNED',
        { 
          userId, 
          isAuthor: proposal?.authorId === userId,
          signedAt: new Date(),
          proposalStatus: proposal?.status || 'DRAFT'
        }
      );
      
      // If this is the user's own proposal, award bonus XP for self-signing
      if (proposal?.authorId === userId) {
        await xpService.awardXP(userId, ActivityType.SELF_SIGNED_PROPOSAL, { 
          proposalId,
          proposalTitle: proposal?.title || 'Unknown Proposal'
        });
      }
      
    } catch (error) {
      console.error('Error tracking proposal sign:', error);
      throw error;
    }
  }
  
  // Track when a user comments on a proposal
  async trackProposalComment(userId: string, proposalId: string, commentId: string) {
    try {
      // Count how many comments the user has made on this proposal
      const comments = await queryObjects('comment', { userId, proposalId });
      const commentCount = comments.filter(c => c.data.id !== commentId).length; // Exclude the current comment

      // Award more XP for first comment on a proposal
      const activityType = commentCount === 0 ? 'FIRST_COMMENT_ON_PROPOSAL' : 'COMMENTED';
      const isFirstComment = commentCount === 0;

      // Get the proposal details for the activity log
      const proposals = await queryObjects('proposal', { id: proposalId });
      const proposal = proposals.length > 0 ? proposals[0].data : null;

      // Get the comment details
      const commentObjs = await queryObjects('comment', { id: commentId });
      const comment = commentObjs.length > 0 ? commentObjs[0].data : null;

      // TODO: Store comment event as signed object in HybridStorage
      // TODO: Update impact score via decentralized method
      return true; // Placeholder
    } catch (error) {
      console.error('Error tracking proposal comment:', error);
      throw error;
    }
  }


  // Track when a user creates a proposal
  async trackProposalCreation(userId: string, proposalId: string) {
    try {
      // Count how many proposals the user has created
      const userProposals = await queryObjects('proposal', { authorId: userId });
      const proposalCount = userProposals.length;

      // Get the proposal details for the activity log
      const proposals = await queryObjects('proposal', { id: proposalId });
      const proposal = proposals.length > 0 ? proposals[0].data : null;

      // Calculate content-based metrics
      const content = typeof proposal?.content === 'string' ? proposal.content : '';
      const contentLength = content.length;
      const wordCount = content ? content.split(/\s+/).length : 0;
      const tagCount = proposal?.tags?.length || 0;
      const isFirstProposal = proposalCount === 1;

      // TODO: Store proposal creation event as signed object in HybridStorage
      // TODO: Update impact score via decentralized method
      // TODO: Store bonus XP event if first proposal
      return true; // Placeholder
    } catch (error) {
      console.error('Error tracking proposal creation:', error);
      throw error;
    }
  }


  // Helper method to determine if a view should award XP
  private async shouldAwardViewXP(userId: string, proposalId: string, duration: number, completed: boolean): Promise<boolean> {
    // Minimum duration in seconds to count as a valid view
    const MIN_DURATION = 30; // 30 seconds
    if (duration < MIN_DURATION && !completed) {
      return false;
    }
    // Query HybridStorage for last view
    const allViews = await queryObjects('proposalView', { userId, proposalId });
    const lastView = allViews.length > 0 ? allViews[0] : undefined;
    if (lastView) {
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      if (lastView.data.timestamp > oneHourAgo) {
        return false;
      }
    }
    return true;
  }
}

export const proposalXPService = new ProposalXPService();
