import hybridStorage from '../hybrid-storage';
import { viewLogStorage } from '../hybrid-storage-user';

const pollViews = viewLogStorage.make('pollView');
const byType = async (type: string) =>
  ((await hybridStorage.query<any>({ type })) as any[]).map(o => o.data ?? o);
import { ActivityType } from './gamification-utils';
import { xpService } from './xp-service';
import { impactScoreService } from './impact-score.service';
import { badgeService } from './badge.service';

// Cooldown periods in milliseconds
const COOLDOWNS = {
  VIEW: 5 * 60 * 1000, // 5 minutes
  VOTE: 30 * 60 * 1000, // 30 minutes
  COMMENT: 30 * 60 * 1000, // 30 minutes
  CREATE: 2 * 60 * 60 * 1000, // 2 hours
} as const;

const awardXPAmount = async (...args: Parameters<typeof xpService.awardXP>): Promise<number> =>
  (await xpService.awardXP(...args)).xpEarned;

class PollGamificationService {
  /**
   * Track when a user views a poll and award XP based on engagement
   * @param userId - The ID of the user viewing the poll
   * @param pollId - The ID of the poll being viewed
   * @param duration - Duration of the view in milliseconds
   * @returns Object containing XP awarded and engagement level
   */
  async trackPollView(
    userId: string,
    pollId: string,
    duration: number = 0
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
      
      if (recentView) {
        // Update the existing view with new duration
        currentDuration = Math.max(duration, recentView.duration || 0);
        
        await pollViews.update(recentView.id, { duration: currentDuration });
        
        // Only award XP if this is a significant duration increase
        if (currentDuration >= 30000 && (recentView.duration || 0) < 30000) {
          xpAwarded = await this.awardPollViewXP(userId, pollId, currentDuration);
          engagementLevel = currentDuration >= 120000 ? 'deep' : 'medium';
        }
        
        return { xpAwarded, engagementLevel };
      }
      
      // Create a new view record
      await pollViews.create(userId, pollId, {
        duration: currentDuration,
        viewedAt: now.toISOString(),
      });
      
      // Award XP for viewing the poll
      xpAwarded = await this.awardPollViewXP(userId, pollId, currentDuration);
      
      if (currentDuration >= 120000) {
        engagementLevel = 'deep';
      } else if (currentDuration >= 30000) {
        engagementLevel = 'medium';
      }
      
      return { xpAwarded, engagementLevel };
    } catch (error) {
      console.error('Error tracking poll view:', error);
      return { xpAwarded: 0, engagementLevel: 'minimal' };
    }
  }
  
  /**
   * Helper method to award XP for poll views
   */
  private async awardPollViewXP(userId: string, pollId: string, duration: number): Promise<number> {
    let xpAwarded = 0;
    
    // Award XP based on view duration
    if (duration >= 120000) {
      xpAwarded = await awardXPAmount(userId, ActivityType.DEEP_VIEW, {
        pollId, 
        duration 
      });
    } else if (duration >= 30000) {
      xpAwarded = await awardXPAmount(userId, ActivityType.MEDIUM_VIEW, {
        pollId, 
        duration 
      });
    } else if (duration >= 5000) {
      xpAwarded = await awardXPAmount(userId, ActivityType.MIN_VIEW, {
        pollId, 
        duration 
      });
    }
    
    // Update impact score for the poll
    if (xpAwarded > 0) {
      await impactScoreService.updatePollImpactScore(
        pollId,
        'POLL_VIEWED',
        { userId, duration, xpAwarded }
      );
    }
    
    return xpAwarded;
  }
  
  /**
   * Track when a user votes in a poll and award XP
   * @param userId - The ID of the user who voted
   * @param pollId - The ID of the poll
   * @param optionId - The ID of the selected option
   * @param isRankedChoice - Whether this is a ranked-choice vote
   * @returns The amount of XP awarded
   */
  async trackPollVote(
    userId: string,
    pollId: string,
    optionId: string,
    isRankedChoice: boolean = false
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.VOTE);
      
      // Check for recent votes to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.VOTE;
      const myVotes = (await byType('vote')).filter((v: any) => v.userId === userId);
      const recentVote = myVotes.find((v: any) =>
        v.pollId === pollId && new Date(v.createdAt ?? 0).getTime() >= cutoff);

      if (recentVote) {
        return 0; // Already voted recently, no XP
      }

      // Count user's total votes in this poll for ranked choice badges
      const userVotesInPoll = myVotes.filter((v: any) => v.pollId === pollId).length;

      // Count user's total votes across all polls
      const totalVotes = myVotes.filter((v: any) => v.pollId != null).length;
      
      // Award XP for voting
      const activityType = isRankedChoice ? ActivityType.RANKED_CHOICE_VOTE : ActivityType.SIMPLE_VOTE;
      const xpAwarded = await awardXPAmount(userId, activityType, {
        pollId,
        optionId,
        isRankedChoice,
        voteCount: userVotesInPoll + 1, // +1 for current vote
        totalVotes: totalVotes + 1, // +1 for current vote
      });
      
      // Check for badge awards
      await badgeService.checkForNewBadges(userId, 'POLL_VOTE', totalVotes + 1);
      
      // Special badge for first vote
      if (totalVotes === 0) {
        await badgeService.checkForNewBadges(userId, 'FIRST_VOTE', 1);
      }
      
      // Update impact score for the poll
      await impactScoreService.updatePollImpactScore(
        pollId,
        'POLL_VOTE',
        { 
          userId, 
          optionId, 
          isRankedChoice,
          xpAwarded,
          totalVotes: totalVotes + 1,
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking poll vote:', error);
      return 0;
    }
  }
  
  /**
   * Track when a user creates a poll and award XP
   * @param userId - The ID of the user who created the poll
   * @param pollId - The ID of the created poll
   * @param optionsCount - Number of options in the poll
   * @param hasCustomOptions - Whether the poll allows custom options
   * @returns The amount of XP awarded
   */
  async trackPollCreation(
    userId: string,
    pollId: string,
    optionsCount: number = 2,
    hasCustomOptions: boolean = false
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.CREATE);
      
      // Check for recent creations to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.CREATE;
      const myPolls = (await byType('poll')).filter((p: any) => (p.createdById ?? p.authorId) === userId);
      const recentCreation = myPolls.find((p: any) => new Date(p.createdAt ?? 0).getTime() >= cutoff);

      if (recentCreation) {
        return 0; // Already created recently, no XP
      }

      // Count user's total created polls
      const totalPolls = myPolls.length;
      
      // Award XP for creating a poll
      let xpAwarded = await awardXPAmount(userId, ActivityType.CREATED_POLL, {
        pollId,
        optionsCount,
        hasCustomOptions,
        totalPolls: totalPolls + 1, // +1 for current poll
      });
      
      // Bonus XP for polls with more options or custom options
      if (optionsCount > 3) {
        xpAwarded += await awardXPAmount(userId, ActivityType.POLL_WITH_MULTIPLE_OPTIONS, {
          pollId,
          optionsCount,
        });
      }
      
      if (hasCustomOptions) {
        xpAwarded += await awardXPAmount(userId, ActivityType.POLL_WITH_CUSTOM_OPTIONS, {
          pollId,
        });
      }
      
      // Check for badge awards
      await badgeService.checkForNewBadges(userId, 'POLL_CREATE', totalPolls + 1);
      
      // Update impact score for the poll
      await impactScoreService.updatePollImpactScore(
        pollId,
        'POLL_CREATED',
        { 
          userId, 
          optionsCount, 
          hasCustomOptions,
          xpAwarded,
          totalPolls: totalPolls + 1,
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking poll creation:', error);
      return 0;
    }
  }
  
  /**
   * Track when a poll receives engagement (comments, shares, etc.)
   * @param pollId - The ID of the poll
   * @param engagementType - Type of engagement ('COMMENT' | 'SHARE' | 'LIKE')
   * @param userId - The ID of the user who engaged
   * @returns The amount of XP awarded to the poll creator
   */
  async trackPollEngagement(
    pollId: string,
    engagementType: 'COMMENT' | 'SHARE' | 'LIKE',
    userId: string
  ): Promise<number> {
    try {
      // Get the poll to find the creator
      const poll = (await byType('poll')).find((p: any) => p.id === pollId);
      const creatorId = poll ? (poll.createdById ?? poll.authorId) : null;

      if (!creatorId) {
        return 0; // Poll not found or has no creator
      }

      // Don't award XP for self-engagement
      if (creatorId === userId) {
        return 0;
      }
      
      // Check cooldown based on engagement type
      const cooldownExpiry = new Date(Date.now() - COOLDOWNS[engagementType === 'COMMENT' ? 'COMMENT' : 'VOTE']);
      
      // comment/like/share objects aren't migrated yet — dedupe queries
      // the object types if/when they exist.
      const typeMap: Record<string, string> = { COMMENT: 'comment', LIKE: 'like', SHARE: 'share' };
      const etype = typeMap[engagementType];
      let recentEngagement;
      if (etype) {
        const cutoff = cooldownExpiry.getTime();
        recentEngagement = (await byType(etype)).find((e: any) =>
          e.userId === userId && e.pollId === pollId &&
          new Date(e.createdAt ?? 0).getTime() >= cutoff);
      }
      
      if (recentEngagement) {
        return 0; // Already engaged recently, no XP
      }
      
      // Count total engagement for this poll
      const totalEngagement = await this.getPollEngagementCount(pollId);
      
      // Award XP to the poll creator
      let xpAwarded = 0;
      
      switch (engagementType) {
        case 'COMMENT':
          xpAwarded = await awardXPAmount(
            creatorId,
            'POLL_COMMENT_RECEIVED',
            {
              pollId, 
              commenterId: userId,
              totalEngagement,
            }
          );
          break;
          
        case 'LIKE':
          xpAwarded = await awardXPAmount(
            creatorId,
            'POLL_LIKE_RECEIVED',
            {
              pollId, 
              likerId: userId,
              totalEngagement,
            }
          );
          break;
          
        case 'SHARE':
          xpAwarded = await awardXPAmount(
            creatorId,
            'POLL_SHARED',
            {
              pollId, 
              sharerId: userId,
              totalEngagement,
            }
          );
          break;
      }
      
      // Check for badge awards for high engagement
      if (totalEngagement >= 10) {
        await badgeService.checkForNewBadges(creatorId, 'POLL_ENGAGEMENT', totalEngagement);
      }
      
      // Check for popular poll badge (100+ votes)
      const voteCount = (await byType('vote')).filter((v: any) => v.pollId === pollId).length;
      if (voteCount >= 100) {
        await badgeService.checkForNewBadges(creatorId, 'POLL_VOTES', voteCount);
      }
      
      // Update impact score for the poll
      await impactScoreService.updatePollImpactScore(
        pollId,
        `POLL_${engagementType}`,
        {
          userId: creatorId,
          engagementType,
          xpAwarded,
          totalEngagement,
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking poll engagement:', error);
      return 0;
    }
  }
  
  /**
   * Helper method to get total engagement count for a poll
   */
  private async getPollEngagementCount(pollId: string): Promise<number> {
    const [comments, likes, shares, votes] = await Promise.all(
      ['comment', 'like', 'share', 'vote'].map(async t =>
        (await byType(t)).filter((x: any) => x.pollId === pollId).length
      )
    );

    return comments + likes + shares + votes;
  }
}

export const pollGamificationService = new PollGamificationService();
