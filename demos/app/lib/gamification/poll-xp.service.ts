import hybridStorage from '../hybrid-storage';
import { viewLogStorage } from '../hybrid-storage-user';
import { xpService } from './xp-service';
import { impactScoreService } from './impact-score.service';
import { ActivityType } from './gamification-utils';

const pollViews = viewLogStorage.make('pollView');

// Engagement thresholds in milliseconds
const ENGAGEMENT_THRESHOLDS = {
  MIN_VIEW_DURATION: 3000, // 3 seconds
  MEDIUM_VIEW_DURATION: 15000, // 15 seconds
  DEEP_VIEW_DURATION: 60000, // 1 minute
} as const;

// Cooldown periods in milliseconds
const COOLDOWNS = {
  VIEW: 5 * 60 * 1000, // 5 minutes
  VOTE: 30 * 60 * 1000, // 30 minutes
  COMMENT: 30 * 60 * 1000, // 30 minutes
  CREATE: 60 * 60 * 1000, // 1 hour
} as const;

class PollXPService {
  /**
   * Tracks when a user views a poll and awards XP based on engagement
   * @param userId - The ID of the user viewing the poll
   * @param pollId - The ID of the poll being viewed
   * @param duration - Duration of the view in milliseconds
   * @param completed - Whether the user completed viewing the poll
   * @returns Object containing XP awarded and engagement level
   */
  async trackPollView(
    userId: string,
    pollId: string,
    duration: number = 0,
    completed: boolean = false
  ): Promise<{ xpAwarded: number; engagementLevel: 'minimal' | 'medium' | 'deep' }> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.VIEW);
      
      // Check for recent views to prevent XP farming
      const recentView = await pollViews.recent(userId, pollId, COOLDOWNS.VIEW);
      
      // Initialize variables to track XP and engagement
      let xpAwarded = 0;
      let engagementLevel: 'minimal' | 'medium' | 'deep' = 'minimal';
      let currentDuration = duration;
      let currentCompleted = completed;
      
      if (recentView) {
        // Update the existing view with new duration and completion status
        currentDuration = Math.max(duration, recentView.duration || 0);
        currentCompleted = completed || recentView.completed;
        
        await pollViews.update(recentView.id, {
          duration: currentDuration,
          completed: currentCompleted,
        });
        
        // Only award XP if this is a new completion or significant duration increase
        if ((completed && !recentView.completed) || 
            (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION && 
             recentView.duration < ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION)) {
          
          // Determine engagement level based on duration
          if (currentDuration >= ENGAGEMENT_THRESHOLDS.DEEP_VIEW_DURATION) {
            engagementLevel = 'deep';
            xpAwarded = (await xpService.awardXP(userId, 'DEEP_VIEW', { pollId, duration: currentDuration })).xpEarned;
          } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION) {
            engagementLevel = 'medium';
            xpAwarded = (await xpService.awardXP(userId, 'MEDIUM_VIEW', { pollId, duration: currentDuration })).xpEarned;
          } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
            xpAwarded = (await xpService.awardXP(userId, 'MIN_VIEW', { pollId, duration: currentDuration })).xpEarned;
          }
          
          // Update impact score for completed views
          if (completed && !recentView.completed) {
            await impactScoreService.updatePollImpactScore(
              pollId,
              'POLL_VIEW_COMPLETED',
              { userId, duration: currentDuration, engagementLevel }
            );
          }
        }
        
        return { xpAwarded, engagementLevel };
      }
      
      // Create a new view record
      await pollViews.create(userId, pollId, {
        duration: currentDuration,
        completed: currentCompleted,
        viewedAt: now.toISOString(),
      });
      
      // Award XP based on engagement level
      if (currentDuration >= ENGAGEMENT_THRESHOLDS.DEEP_VIEW_DURATION) {
        engagementLevel = 'deep';
        xpAwarded = (await xpService.awardXP(userId, 'DEEP_VIEW', { pollId, duration: currentDuration })).xpEarned;
      } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION) {
        engagementLevel = 'medium';
        xpAwarded = (await xpService.awardXP(userId, 'MEDIUM_VIEW', { pollId, duration: currentDuration })).xpEarned;
      } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
        xpAwarded = (await xpService.awardXP(userId, 'MIN_VIEW', { pollId, duration: currentDuration })).xpEarned;
      }
      
      // Update impact score for completed views
      if (completed) {
        await impactScoreService.updatePollImpactScore(
          pollId,
          'POLL_VIEW_COMPLETED',
          { userId, duration: currentDuration, engagementLevel }
        );
      }
      
      return { xpAwarded, engagementLevel };
    } catch (error) {
      console.error('Error tracking poll view:', error);
      return { xpAwarded: 0, engagementLevel: 'minimal' };
    }
  }
  
  /**
   * Awards XP for voting in a poll
   * @param userId - The ID of the user who voted
   * @param pollId - The ID of the poll
   * @param optionId - The ID of the selected option
   * @returns The amount of XP awarded
   */
  async trackVote(
    userId: string,
    pollId: string,
    optionId: string
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.VOTE);
      
      // Check for recent votes to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.VOTE;
      const recentVote = (await hybridStorage.query<any>({ type: 'vote' }) as any[])
        .map(o => o.data ?? o)
        .find((v: any) => v.userId === userId && v.pollId === pollId &&
          new Date(v.createdAt ?? 0).getTime() >= cutoff);

      if (recentVote) {
        return 0; // Already voted recently, no XP
      }
      
      // Award XP for voting
      const xpAwarded = (await xpService.awardXP(userId, 'VOTED_IN_POLL', { 
        pollId,
        optionId,
        timestamp: now.toISOString() 
      })).xpEarned;
      
      // Update impact score for the poll
      await impactScoreService.updatePollImpactScore(
        pollId,
        'VOTE_CAST',
        { userId, optionId }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking poll vote:', error);
      return 0;
    }
  }
  
  /**
   * Awards XP for creating a poll
   * @param userId - The ID of the user who created the poll
   * @param pollId - The ID of the created poll
   * @param hasMultipleOptions - Whether the poll has multiple options
   * @param hasCustomOptions - Whether the poll has custom options
   * @returns The amount of XP awarded
   */
  async trackPollCreation(
    userId: string,
    pollId: string,
    hasMultipleOptions: boolean = false,
    hasCustomOptions: boolean = false
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.CREATE);
      
      // Check for recent creations to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.CREATE;
      const recentCreation = (await hybridStorage.query<any>({ type: 'poll' }) as any[])
        .map(o => o.data ?? o)
        .find((p: any) => (p.createdById ?? p.authorId) === userId &&
          new Date(p.createdAt ?? 0).getTime() >= cutoff);
      
      if (recentCreation) {
        return 0; // Already created a poll recently, no XP
      }
      
      // Base XP for creating a poll
      let xpAwarded = (await xpService.awardXP(userId, 'CREATED_POLL', { 
        pollId,
        timestamp: now.toISOString() 
      })).xpEarned;
      
      // Bonus XP for having multiple options
      if (hasMultipleOptions) {
        xpAwarded += (await xpService.awardXP(userId, 'POLL_WITH_MULTIPLE_OPTIONS', { 
          pollId,
          timestamp: now.toISOString() 
        })).xpEarned;
      }
      
      // Bonus XP for allowing custom options
      if (hasCustomOptions) {
        xpAwarded += (await xpService.awardXP(userId, 'POLL_WITH_CUSTOM_OPTIONS', { 
          pollId,
          timestamp: now.toISOString() 
        })).xpEarned;
      }
      
      // Update impact score for the poll
      await impactScoreService.updatePollImpactScore(
        pollId,
        'POLL_CREATED',
        { 
          userId, 
          hasMultipleOptions, 
          hasCustomOptions,
          xpAwarded
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking poll creation:', error);
      return 0;
    }
  }
  
  /**
   * Awards XP for commenting on a poll
   * @param userId - The ID of the user who commented
   * @param pollId - The ID of the poll
   * @param commentId - The ID of the comment
   * @param commentLength - The length of the comment in characters
   * @returns The amount of XP awarded
   */
  async trackPollComment(
    userId: string,
    pollId: string,
    commentId: string,
    commentLength: number
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.COMMENT);
      
      // Check for recent comments to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.COMMENT;
      const recentComment = (await hybridStorage.query<any>({ type: 'comment' }) as any[])
        .map(o => o.data ?? o)
        .find((c: any) => c.userId === userId && c.pollId === pollId &&
          new Date(c.createdAt ?? 0).getTime() >= cutoff);
      
      if (recentComment) {
        return 0; // Already commented recently, no XP
      }
      
      // Base XP for commenting
      let xpAwarded = (await xpService.awardXP(userId, 'COMMENTED_ON_POLL', { 
        pollId,
        commentId,
        timestamp: now.toISOString() 
      })).xpEarned;
      
      // Bonus XP for longer, more thoughtful comments
      if (commentLength > 100) {
        xpAwarded += (await xpService.awardXP(userId, 'DETAILED_POLL_COMMENT', { 
          pollId,
          commentId,
          commentLength,
          timestamp: now.toISOString() 
        })).xpEarned;
      }
      
      // Update impact score for the poll
      await impactScoreService.updatePollImpactScore(
        pollId,
        'COMMENT_ADDED',
        { 
          userId, 
          commentId, 
          commentLength,
          xpAwarded
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking poll comment:', error);
      return 0;
    }
  }
  
  /**
   * Awards XP when a poll reaches a participation milestone
   * @param pollId - The ID of the poll
   * @param participantCount - The number of participants
   * @param milestone - The milestone that was reached (e.g., 10, 50, 100)
   * @returns The amount of XP awarded to the poll creator
   */
  async trackParticipationMilestone(
    pollId: string,
    participantCount: number,
    milestone: number
  ): Promise<number> {
    try {
      // Get the poll creator
      const poll = (await hybridStorage.query<any>({ type: 'poll' }) as any[])
        .map(o => o.data ?? o)
        .find((p: any) => p.id === pollId);
      
      if (!poll) {
        return 0; // Poll not found
      }
      
      // Award XP for reaching a participation milestone
      const xpAwarded = (await xpService.awardXP(poll.createdById ?? poll.authorId, 'POLL_REACHED_PARTICIPATION', {
        pollId,
        participantCount,
        milestone,
        timestamp: new Date().toISOString() 
      })).xpEarned;
      
      // Update impact score for the poll
      await impactScoreService.updatePollImpactScore(
        pollId,
        'PARTICIPATION_MILESTONE',
        { 
          participantCount, 
          milestone,
          xpAwarded
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking participation milestone:', error);
      return 0;
    }
  }
}

export const pollXPService = new PollXPService();
