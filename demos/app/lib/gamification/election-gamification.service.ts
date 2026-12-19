import hybridStorage from '../hybrid-storage';
import { viewLogStorage } from '../hybrid-storage-user';

const electionViews = viewLogStorage.make('electionView');
const byType = async (type: string) =>
  ((await hybridStorage.query<any>({ type })) as any[]).map(o => o.data ?? o);
import { ActivityType } from './gamification-utils';
import { xpService } from './xp-service';
import { impactScoreService } from './impact-score.service';
import { badgeService } from './badge.service';
import { 
  Election, 
  Poll, 
  ImpactScoreResult, 
  GamificationEvent,
  ViewEngagement,
  Vote as VoteType,
  Comment as CommentType
} from './gamification.types';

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

const awardXPAmount = async (...args: Parameters<typeof xpService.awardXP>): Promise<number> =>
  (await xpService.awardXP(...args)).xpEarned;

class ElectionGamificationService {
  /**
   * Track when a user views an election and award XP based on engagement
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
            xpAwarded = await awardXPAmount(userId, ActivityType.DEEP_VIEW, {
              electionId, 
              duration: currentDuration 
            });
          } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION) {
            engagementLevel = 'medium';
            xpAwarded = await awardXPAmount(userId, ActivityType.MEDIUM_VIEW, {
              electionId, 
              duration: currentDuration 
            });
          } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
            xpAwarded = await awardXPAmount(userId, ActivityType.MIN_VIEW, {
              electionId, 
              duration: currentDuration 
            });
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
        xpAwarded = await awardXPAmount(userId, ActivityType.DEEP_VIEW, {
          electionId, 
          duration: currentDuration 
        });
      } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MEDIUM_VIEW_DURATION) {
        engagementLevel = 'medium';
        xpAwarded = await awardXPAmount(userId, ActivityType.MEDIUM_VIEW, {
          electionId, 
          duration: currentDuration 
        });
      } else if (currentDuration >= ENGAGEMENT_THRESHOLDS.MIN_VIEW_DURATION) {
        xpAwarded = await awardXPAmount(userId, ActivityType.MIN_VIEW, {
          electionId, 
          duration: currentDuration 
        });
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
   * Track when a user votes in an election and award XP
   * @param userId - The ID of the user who voted
   * @param electionId - The ID of the election
   * @param candidateId - The ID of the candidate voted for
   * @param isRankedChoice - Whether this is a ranked-choice vote
   * @returns The amount of XP awarded
   */
  async trackElectionVote(
    userId: string,
    electionId: string,
    candidateId: string | null,
    isRankedChoice: boolean = false,
    isWriteIn: boolean = false
  ): Promise<number> {
    try {
      const now = new Date();
      const cooldownExpiry = new Date(now.getTime() - COOLDOWNS.VOTE);
      
      // Check for recent votes to prevent XP farming
      const cutoff = now.getTime() - COOLDOWNS.VOTE;
      const myVotes = (await byType('election-vote')).filter((v: any) => v.voterId === userId);
      const recentVote = myVotes.find((v: any) =>
        v.electionId === electionId && new Date(v.createdAt ?? 0).getTime() >= cutoff);

      if (recentVote) {
        return 0; // Already voted recently, no XP
      }

      // Count user's total votes in this election for ranked choice badges
      const userVotesInElection = myVotes.filter((v: any) => v.electionId === electionId).length;

      // Count user's total votes across all elections
      const totalVotes = myVotes.length;
      
      // Award XP for voting
      const activityType = isRankedChoice ? ActivityType.RANKED_CHOICE_VOTE : ActivityType.SIMPLE_VOTE;
      const xpAwarded = await awardXPAmount(userId, activityType, {
        electionId,
        isRankedChoice,
        isWriteIn,
        voteCount: userVotesInElection + 1, // +1 for current vote
        totalVotes: totalVotes + 1, // +1 for current vote
      });
      
      // Check for badge awards
      await badgeService.checkForNewBadges(userId, 'ELECTION_VOTE', totalVotes + 1);
      
      // Special badge for ranked choice voting
      if (isRankedChoice) {
        await badgeService.checkForNewBadges(userId, 'RANKED_VOTE', userVotesInElection + 1);
      }

      // Update impact score for the election
      await impactScoreService.updateElectionImpactScore(
        electionId,
        'VOTE_CAST',
        { 
          userId, 
          candidateId, 
          isRankedChoice, 
          isWriteIn,
          xpAwarded 
        }
      );
      
      // If this is a ranked-choice vote, award additional XP
      if (isRankedChoice) {
        await awardXPAmount(
          userId, 
          ActivityType.PARTICIPATED_IN_ELECTION, 
          { 
            electionId, 
            participationType: 'RANKED_CHOICE_VOTE',
            timestamp: now.toISOString() 
          }
        );
      }
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking election vote:', error);
      return 0;
    }
  }
  
  /**
   * Track when a user creates an election and award XP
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
      const myElections = (await byType('election')).filter((e: any) => e.createdBy === userId);
      const recentCreation = myElections.find((e: any) => new Date(e.createdAt ?? 0).getTime() >= cutoff);

      if (recentCreation) {
        return 0; // Recently created an election, no XP
      }

      // Count user's total elections
      const totalElections = myElections.length;

      // Award XP for creating the election
      const xpAwarded = await awardXPAmount(
        userId,
        ActivityType.CREATED_ELECTION,
        {
          electionId,
          hasMultipleCandidates,
          hasCustomTerms,
          totalElections: totalElections + 1,
          timestamp: now.toISOString(),
        }
      );

      // Check for badge awards
      await badgeService.checkForNewBadges(userId, 'ELECTION_CREATE', totalElections + 1);
    
    // Update impact score
    await impactScoreService.updateElectionImpactScore(
      electionId,
      'ELECTION_CREATED',
      { 
        userId, 
        hasMultipleCandidates, 
        hasCustomTerms,
        xpAwarded,
        totalElections: totalElections + 1,
      }
    );
    
    return xpAwarded;
  } catch (error) {
    console.error('Error tracking election creation:', error);
    return 0;
  }
}

/**
 * Track when a user is nominated as a candidate and award XP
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
    // Check if already nominated — candidates are embedded on elections
    const elections = await byType('election');
    const allCandidates = elections.flatMap((e: any) => e.candidates ?? []);
    if (allCandidates.some((c: any) => c.userId === userId && c.electionId === electionId)) {
      return 0; // Already nominated, no XP
    }

    // Count user's total candidacies
    const totalCandidacies = allCandidates.filter((c: any) => c.userId === userId).length;
    
    // Award XP for being nominated
    const xpAwarded = await awardXPAmount(
      userId,
      ActivityType.NOMINATED_CANDIDATE,
      { 
        electionId,
        isSelfNomination,
        totalCandidacies: totalCandidacies + 1, // +1 for current nomination
        timestamp: new Date().toISOString() 
      }
    );
    
    // Check for badge awards
    await badgeService.checkForNewBadges(userId, 'BECAME_CANDIDATE', totalCandidacies + 1);
    
    // Update impact score
    await impactScoreService.updateElectionImpactScore(
      electionId,
      'CANDIDATE_NOMINATION',
      { 
        userId, 
        isSelfNomination,
        xpAwarded,
        totalCandidacies: totalCandidacies + 1,
      }
    );
    
    return xpAwarded;
  } catch (error) {
    console.error('Error tracking candidate nomination:', error);
    return 0;
  }
}

/**
 * Track when a user wins an election and award XP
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
    // Count user's total election wins
    const electionWins = (await byType('election'))
      .filter((e: any) => e.winnerId === userId && e.status === 'COMPLETED').length;
    
    // Award XP for winning the election
    const votePercentage = totalVotes > 0 ? (voteCount / totalVotes) * 100 : 0;
    const xpAwarded = await awardXPAmount(userId, ActivityType.ELECTION_WINNER, {
      electionId,
      voteCount,
      totalVotes,
      votePercentage,
      totalWins: electionWins + 1, // +1 for current win
      timestamp: new Date().toISOString() 
    });
    
    // Check for badge awards
    await badgeService.checkForNewBadges(userId, 'WON_ELECTION', electionWins + 1);
    
    // Update impact score
    await impactScoreService.updateElectionImpactScore(
      electionId,
      'ELECTION_WIN',
      { 
        userId, 
        voteCount,
        totalVotes,
        votePercentage,
        xpAwarded,
        totalWins: electionWins + 1,
      });

      return xpAwarded;
    } catch (error) {
      console.error('Error tracking election win:', error);
      return 0;
    }
  }

  /**
   * Track when a user participates in an election (voting or being a candidate)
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
      // Count user's total participations
      const totalParticipations = participationType === 'VOTED'
        ? (await byType('election-vote')).filter((v: any) => v.voterId === userId).length
        : (await byType('election'))
            .flatMap((e: any) => e.candidates ?? [])
            .filter((c: any) => c.userId === userId).length;
      
      // Award XP for participating in the election
      const xpAwarded = await awardXPAmount(userId, ActivityType.PARTICIPATED_IN_ELECTION, {
        electionId,
        participationType,
        totalParticipations: totalParticipations + 1, // +1 for current participation
        timestamp: new Date().toISOString() 
      });
      
      // Check for badge awards
      await badgeService.checkForNewBadges(
        userId, 
        participationType === 'VOTED' ? 'ELECTION_VOTE' : 'BECAME_CANDIDATE',
        totalParticipations + 1
      );
      
      // Check for democracy champion badge (participation in all types)
      const elections = await byType('election');
      const hasVoted = (await byType('election-vote')).some((v: any) => v.voterId === userId);
      const hasBeenCandidate = elections
        .flatMap((e: any) => e.candidates ?? [])
        .some((c: any) => c.userId === userId);
      const hasCreatedElection = elections.some((e: any) => e.createdBy === userId);
      
      if (hasVoted && hasBeenCandidate && hasCreatedElection) {
        await badgeService.checkForNewBadges(userId, 'FULL_PARTICIPATION', 1);
      }
      
      // Update impact score for the election
      await impactScoreService.updateElectionImpactScore(
        electionId,
        'ELECTION_PARTICIPATION',
        { 
          userId, 
          participationType, 
          xpAwarded,
          totalParticipations: totalParticipations + 1,
        }
      );
      
      return xpAwarded;
    } catch (error) {
      console.error('Error tracking election participation:', error);
      return 0;
    }
  }
}

export const electionGamificationService = new ElectionGamificationService();
