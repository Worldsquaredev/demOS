import hybridStorage from '../hybrid-storage';
import { viewLogStorage } from '../hybrid-storage-user';
import { xpService } from './xp-service';
import { impactScoreService } from './impact-score.service';
import { ActivityType } from './gamification-utils';

const electionViews = viewLogStorage.make('electionView');

// TODO: Replace TransactionClient with decentralized storage interface.

// Engagement thresholds in milliseconds
const ENGAGEMENT_THRESHOLDS = {
  MIN_VIEW_DURATION: 5000, // 5 seconds
  MEDIUM_VIEW_DURATION: 30000, // 30 seconds
  DEEP_VIEW_DURATION: 120000, // 2 minutes
} as const;

// Cooldown periods in milliseconds
const COOLDOWNS = {
  VIEW: 5 * 60 * 1000, // 5 minutes
  VOTE: 30 * 60 * 1000, // 30 minutes
  COMMENT: 30 * 60 * 1000, // 30 minutes
  CREATE: 2 * 60 * 60 * 1000, // 2 hours
} as const;

class ElectionXPService {
  /**
   * Tracks when a user views an election and awards XP based on engagement
   * @param userId - The ID of the user viewing the election
   * @param electionId - The ID of the election being viewed
   * @param duration - Duration of the view in milliseconds
   * @param completed - Whether the user completed viewing the election
   * @returns Object containing XP awarded and engagement level
   */
  async trackElectionView(
    userId: string,
    electionId: string,
    duration: number = 0,
    completed: boolean = false
  ): Promise<{ xpAwarded: number; engagementLevel: 'minimal' | 'medium' | 'deep' }> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.VIEW);
      
      // Check for recent views to prevent XP farming
      const recentView = await electionViews.recent(userId, electionId, COOLDOWNS.VIEW);
      
      // Initialize variables to track XP and engagement
      let xpAwarded = 0;
      let engagementLevel: 'minimal' | 'medium' | 'deep' = 'minimal';
      let currentDuration = duration;
      let currentCompleted = completed;
      
      if (recentView) {
        // Update the existing view with new duration and completion status
        currentDuration = Math.max(duration, recentView.duration || 0);
        currentCompleted = completed || recentView.completed;
        
        await electionViews.update(recentView.id, {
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
            xpAwarded = (await xpService.awardXP(userId, 'DEEP_VIEW', { electionId, duration: currentDuration })).xpEarned;
          } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION) {
            engagementLevel = 'medium';
            xpAwarded = (await xpService.awardXP(userId, 'MEDIUM_VIEW', { electionId, duration: currentDuration })).xpEarned;
          } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
            xpAwarded = (await xpService.awardXP(userId, 'MIN_VIEW', { electionId, duration: currentDuration })).xpEarned;
          }
          
          // Update impact score for completed views
          if (completed && !recentView.completed) {
            await impactScoreService.updateElectionImpactScore(
              electionId,
              'ELECTION_VIEW_COMPLETED',
              { userId, duration: currentDuration, engagementLevel }
            );
          }
        }
        
        return { xpAwarded, engagementLevel };
      }
      
      // Create a new view record
      await electionViews.create(userId, electionId, {
        duration: currentDuration,
        completed: currentCompleted,
        viewedAt: now.toISOString(),
      });
      
      // Award XP based on engagement level
      if (currentDuration >= ENGAGEMENT_THRESHOLDS.DEEP_VIEW_DURATION) {
        engagementLevel = 'deep';
        xpAwarded = (await xpService.awardXP(userId, 'DEEP_VIEW', { electionId, duration: currentDuration })).xpEarned;
      } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION) {
        engagementLevel = 'medium';
        xpAwarded = (await xpService.awardXP(userId, 'MEDIUM_VIEW', { electionId, duration: currentDuration })).xpEarned;
      } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
        xpAwarded = (await xpService.awardXP(userId, 'MIN_VIEW', { electionId, duration: currentDuration })).xpEarned;
      }
      
      // Update impact score for completed views
      if (completed) {
        await impactScoreService.updateElectionImpactScore(
          electionId,
          'ELECTION_VIEW_COMPLETED',
          { userId, duration: currentDuration, engagementLevel }
        );
      }
      
      return { xpAwarded, engagementLevel };
    } catch (error) {
      console.error('Error tracking election view:', error);
      return { xpAwarded: 0, engagementLevel: 'minimal' };
    }
  }
  
  /**
   * Awards XP for voting in an election
   * @param userId - The ID of the user who voted
   * @param electionId - The ID of the election
   * @param isRankedChoice - Whether the vote was in a ranked-choice election
   * @returns The amount of XP awarded
   */
  async trackVote(
    userId: string,
    electionId: string,
    isRankedChoice: boolean = false
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.VOTE);
      
      // Check for recent votes to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.VOTE;
      const recentVote = (await hybridStorage.query<any>({ type: 'election-vote' }) as any[])
        .map(o => o.data ?? o)
        .find((v: any) => v.voterId === userId && v.electionId === electionId &&
          new Date(v.createdAt ?? 0).getTime() >= cutoff);
      
      if (recentVote) {
        return 0; // Already voted recently, no XP
      }
      
      // Award XP for voting
      const activityType = isRankedChoice ? 'RANKED_CHOICE_VOTE' : 'SIMPLE_VOTE';
      const xpAwarded = (await xpService.awardXP(userId, 'VOTED_IN_ELECTION', { 
        electionId,
        isRankedChoice,
        timestamp: now.toISOString() 
      })).xpEarned;
      
      // Update impact score for the election
      await impactScoreService.updateElectionImpactScore(
        electionId,
        'VOTE_CAST',
        { userId, isRankedChoice }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking vote:', error);
      return 0;
    }
  }
  
  /**
   * Awards XP for creating an election
   * @param userId - The ID of the user who created the election
   * @param electionId - The ID of the created election
   * @param hasMultipleCandidates - Whether the election has multiple candidates
   * @param hasCustomTerms - Whether the election has custom terms
   * @returns The amount of XP awarded
   */
  async trackElectionCreation(
    userId: string,
    electionId: string,
    hasMultipleCandidates: boolean = false,
    hasCustomTerms: boolean = false
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.CREATE);
      
      // Check for recent creations to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.CREATE;
      const recentCreation = (await hybridStorage.query<any>({ type: 'election' }) as any[])
        .map(o => o.data ?? o)
        .find((e: any) => e.createdBy === userId &&
          new Date(e.createdAt ?? 0).getTime() >= cutoff);
      
      if (recentCreation) {
        return 0; // Already created an election recently, no XP
      }
      
      // Base XP for creating an election
      let xpAwarded = (await xpService.awardXP(userId, 'CREATED_ELECTION', { 
        electionId,
        timestamp: now.toISOString() 
      })).xpEarned;
      
      // Bonus XP for having multiple candidates
      if (hasMultipleCandidates) {
        xpAwarded += (await xpService.awardXP(userId, 'ELECTION_WITH_MULTIPLE_CANDIDATES', { 
          electionId,
          timestamp: now.toISOString() 
        })).xpEarned;
      }
      
      // Bonus XP for adding custom terms
      if (hasCustomTerms) {
        xpAwarded += (await xpService.awardXP(userId, 'ELECTION_WITH_CUSTOM_TERMS', { 
          electionId,
          timestamp: now.toISOString() 
        })).xpEarned;
      }
      
      // Update impact score for the election
      await impactScoreService.updateElectionImpactScore(
        electionId,
        'ELECTION_CREATED',
        { 
          userId, 
          hasMultipleCandidates, 
          hasCustomTerms,
          xpAwarded
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking election creation:', error);
      return 0;
    }
  }
  
  /**
   * Awards XP for being nominated as a candidate
   * @param userId - The ID of the nominated user
   * @param electionId - The ID of the election
   * @param isSelfNomination - Whether the user nominated themselves
   * @returns The amount of XP awarded
   */
  async trackCandidateNomination(
    userId: string,
    electionId: string,
    isSelfNomination: boolean = false
  ): Promise<number> {
    try {
      // Award XP for being nominated
      const xpAwarded = (await xpService.awardXP(userId, 'NOMINATED_CANDIDATE', { 
        electionId,
        isSelfNomination,
        timestamp: new Date().toISOString() 
      })).xpEarned;
      
      // Update impact score for the election
      await impactScoreService.updateElectionImpactScore(
        electionId,
        'CANDIDATE_NOMINATED',
        { userId, isSelfNomination }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking candidate nomination:', error);
      return 0;
    }
  }
  
  /**
   * Awards XP for winning an election
   * @param userId - The ID of the winning user
   * @param electionId - The ID of the election
   * @param voteCount - The number of votes received
   * @param totalVotes - The total number of votes cast in the election
   * @returns The amount of XP awarded
   */
  async trackElectionWin(
    userId: string,
    electionId: string,
    voteCount: number,
    totalVotes: number
  ): Promise<number> {
    try {
      const votePercentage = totalVotes > 0 ? (voteCount / totalVotes) * 100 : 0;
      
      // Award XP for winning the election
      const xpAwarded = (await xpService.awardXP(userId, 'ELECTION_WINNER', { 
        electionId,
        voteCount,
        totalVotes,
        votePercentage,
        timestamp: new Date().toISOString() 
      })).xpEarned;
      
      // Update impact score for the election
      await impactScoreService.updateElectionImpactScore(
        electionId,
        'ELECTION_WON',
        { 
          userId, 
          voteCount, 
          totalVotes, 
          votePercentage,
          xpAwarded 
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking election win:', error);
      return 0;
    }
  }
  
  /**
   * Awards XP for participating in an election (voting or being a candidate)
   * @param userId - The ID of the participating user
   * @param electionId - The ID of the election
   * @param participationType - Type of participation ('VOTED' or 'CANDIDATE')
   * @returns The amount of XP awarded
   */
  async trackElectionParticipation(
    userId: string,
    electionId: string,
    participationType: 'VOTED' | 'CANDIDATE'
  ): Promise<number> {
    try {
      // Award XP for participating in the election
      const xpAwarded = (await xpService.awardXP(userId, 'PARTICIPATED_IN_ELECTION', { 
        electionId,
        participationType,
        timestamp: new Date().toISOString() 
      })).xpEarned;
      
      // Update impact score for the election
      await impactScoreService.updateElectionImpactScore(
        electionId,
        'ELECTION_PARTICIPATION',
        { userId, participationType }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking election participation:', error);
      return 0;
    }
  }
}

export const electionXPService = new ElectionXPService();
