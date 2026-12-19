export type BadgeType =
  // Basic Engagement
  | 'FIRST_SIGN'
  | 'FIRST_COMMENT'
  | 'FIRST_PROPOSAL'
  | 'FIRST_VOTE'            // First vote in a poll
  | 'FIRST_ELECTION_VOTE'    // First vote in an election
  
  // Engagement Milestones
  | 'SIGN_MASTER'           // Signed 10 proposals
  | 'COMMENT_CONTRIBUTOR'   // Left 10 comments
  | 'PROPOSAL_VISIONARY'    // Created 5 proposals
  | 'COMMUNITY_ENGAGER'     // Interacted with 10 different proposals
  | 'POLL_MASTER'           // Voted in 10 different polls
  | 'ELECTION_PARTICIPANT'  // Voted in 5 different elections
  | 'POLL_CREATOR'          // Created 3 polls
  | 'ELECTION_ORGANIZER'    // Organized 2 elections
  
  // Streak & Consistency
  | 'WEEKLY_STREAK'         // 7-day streak
  | 'MONTHLY_COMMITMENT'    // 30-day streak
  | 'QUARTERLY_DEDICATION'  // 90-day streak
  
  // Community Impact
  | 'DEBATE_CHAMPION'       // 50 comments with replies
  | 'TREND_SETTER'          // Proposal with 100+ views
  | 'COMMUNITY_BUILDER'     // Proposal with 50+ signatures
  | 'POLICY_INFLUENCER'     // Proposal adopted by institution
  | 'POLL_CHAMPION'         // Poll with 100+ votes
  | 'ELECTION_CHAMPION'     // Election with 50+ participants
  | 'POPULAR_POLL'          // Poll with high engagement
  | 'HIGH_STAKES_ELECTION'  // Election with high participation rate
  
  // Special Recognition
  | 'EARLY_ADOPTER'         // Joined in beta
  | 'COMMUNITY_LEADER'      // Top 10% of users
  | 'CIVIC_CHAMPION'        // All other badges unlocked
  | 'DEMOCRACY_CHAMPION'    // Active in all civic features
  
  // Candidate & Campaigning
  | 'FIRST_CANDIDATE'       // First time running as a candidate
  | 'ELECTION_WINNER'       // Won an election
  | 'CAMPAIGN_LEADER'       // Ran a successful campaign
  | 'RANKED_CHOICE_MASTER'  // Voted using ranked choice
  
  // Legacy badges
  | 'DEDICATED_CITIZEN'
  | 'PROPOSAL_MASTER';

export type BadgeTier = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM' | 'DIAMOND';

// Badge category for filtering
export type BadgeCategory = 
  | 'engagement' 
  | 'streak' 
  | 'proposal' 
  | 'comment' 
  | 'milestone' 
  | 'special'
  | 'impact'
  | 'recognition'
  | 'community'
  | 'achievement';

// Badge metadata for display and filtering
export interface BadgeMetadata {
  category: BadgeCategory;
  hidden?: boolean; // For secret badges
  secretDescription?: string; // Shown before unlocking
}

export interface Badge {
  id: string;
  type: BadgeType;
  tier: BadgeTier;
  title: string;
  description: string;
  icon: string;
  xpReward: number;
  criteria: {
    action: string;
    count: number;
    resetInterval?: 'daily' | 'weekly' | 'monthly' | 'never';
  };
  unlockedAt?: Date;
  progress?: number; // 0-100 percentage
  progressCount?: number; // Current progress count
  totalRequired?: number; // Total required for completion
  isSecret?: boolean; // Hidden until earned
  dateEarned?: Date;
  meta: BadgeMetadata;
}

export interface BadgeAward {
  badgeId: string;
  type: BadgeType;
  awardedAt: Date;
  xpEarned: number;
}

// Badge tier weights for sorting and calculations
export const BADGE_TIER_WEIGHTS: Record<BadgeTier, number> = {
  BRONZE: 1,
  SILVER: 2,
  GOLD: 3,
  PLATINUM: 4,
  DIAMOND: 5
};

// Badge tier display names
export const BADGE_TIER_NAMES: Record<BadgeTier, string> = {
  BRONZE: 'Bronze',
  SILVER: 'Silver',
  GOLD: 'Gold',
  PLATINUM: 'Platinum',
  DIAMOND: 'Diamond'
};

// Badge tier colors for UI
export const BADGE_TIER_COLORS: Record<BadgeTier, string> = {
  BRONZE: 'bg-amber-600 text-white',
  SILVER: 'bg-gray-300 text-gray-800',
  GOLD: 'bg-yellow-500 text-yellow-900',
  PLATINUM: 'bg-blue-100 text-blue-800',
  DIAMOND: 'bg-purple-100 text-purple-800'
};

// Badge tier icons for UI
export const BADGE_TIER_ICONS: Record<BadgeTier, string> = {
  BRONZE: 'ðŸ¥‰',
  SILVER: 'ðŸ¥ˆ',
  GOLD: 'ðŸ¥‡',
  PLATINUM: 'ðŸ†',
  DIAMOND: 'ðŸ’Ž'
};

// Helper type for badge criteria
type BadgeCriteria = {
  action: string;
  count: number;
  resetInterval?: 'daily' | 'weekly' | 'monthly' | 'never';
};

export const BADGE_DEFINITIONS: Record<BadgeType, {
  type: BadgeType;
  tier: BadgeTier;
  title: string;
  description: string;
  icon: string;
  xpReward: number;
  criteria: BadgeCriteria;
  meta: BadgeMetadata;
}> = {
  // Basic Engagement
  FIRST_VOTE: {
    type: 'FIRST_VOTE',
    tier: 'BRONZE',
    title: 'First Vote',
    description: 'Cast your first vote in a poll',
    icon: '✓',
    xpReward: 25,
    criteria: {
      action: 'POLL_VOTE',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  FIRST_ELECTION_VOTE: {
    type: 'FIRST_ELECTION_VOTE',
    tier: 'BRONZE',
    title: 'First Election Vote',
    description: 'Participated in your first election',
    icon: '✓✓',
    xpReward: 50,
    criteria: {
      action: 'ELECTION_VOTE',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  FIRST_SIGN: {
    type: 'FIRST_SIGN',
    tier: 'BRONZE',
    title: 'First Signature',
    description: 'Made your voice heard by signing your first proposal',
    icon: 'âœï¸',
    xpReward: 25,
    criteria: {
      action: 'SIGN',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  FIRST_COMMENT: {
    type: 'FIRST_COMMENT',
    tier: 'BRONZE',
    title: 'First Comment',
    description: 'Shared your thoughts on a proposal',
    icon: 'ðŸ’¬',
    xpReward: 25,
    criteria: {
      action: 'COMMENT',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  FIRST_PROPOSAL: {
    type: 'FIRST_PROPOSAL',
    tier: 'SILVER',
    title: 'Proposal Creator',
    description: 'Took the initiative to create your first proposal',
    icon: 'âœ¨',
    xpReward: 100,
    criteria: {
      action: 'PROPOSAL_CREATE',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'proposal' as const
    }
  },

  // Engagement Milestones
  POLL_MASTER: {
    type: 'POLL_MASTER',
    tier: 'SILVER',
    title: 'Poll Master',
    description: 'Voted in 10 different polls',
    icon: '🗳️',
    xpReward: 100,
    criteria: {
      action: 'POLL_VOTE',
      count: 10,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  ELECTION_PARTICIPANT: {
    type: 'ELECTION_PARTICIPANT',
    tier: 'SILVER',
    title: 'Active Voter',
    description: 'Voted in 5 different elections',
    icon: '✅',
    xpReward: 200,
    criteria: {
      action: 'ELECTION_VOTE',
      count: 5,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  POLL_CREATOR: {
    type: 'POLL_CREATOR',
    tier: 'BRONZE',
    title: 'Poll Creator',
    description: 'Created 3 polls',
    icon: '📝',
    xpReward: 150,
    criteria: {
      action: 'POLL_CREATE',
      count: 3,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  ELECTION_ORGANIZER: {
    type: 'ELECTION_ORGANIZER',
    tier: 'SILVER',
    title: 'Election Organizer',
    description: 'Organized 2 elections',
    icon: '🏛️',
    xpReward: 300,
    criteria: {
      action: 'ELECTION_CREATE',
      count: 2,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  SIGN_MASTER: {
    type: 'SIGN_MASTER',
    tier: 'SILVER',
    title: 'Sign Master',
    description: 'Supported 10 different proposals',
    icon: 'ðŸ‘',
    xpReward: 50,
    criteria: {
      action: 'SIGN',
      count: 10,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  COMMENT_CONTRIBUTOR: {
    type: 'COMMENT_CONTRIBUTOR',
    tier: 'SILVER',
    title: 'Active Commenter',
    description: 'Left 10+ comments',
    icon: 'ðŸ’¡',
    xpReward: 50,
    criteria: {
      action: 'COMMENT',
      count: 10,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'comment' as const
    }
  },

  PROPOSAL_VISIONARY: {
    type: 'PROPOSAL_VISIONARY',
    tier: 'GOLD',
    title: 'Visionary',
    description: 'Created 5 different proposals',
    icon: 'ðŸŒŸ',
    xpReward: 200,
    criteria: {
      action: 'PROPOSAL_CREATE',
      count: 5,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'proposal' as const
    }
  },

  COMMUNITY_ENGAGER: {
    type: 'COMMUNITY_ENGAGER',
    tier: 'SILVER',
    title: 'Community Engager',
    description: 'Interacted with 10 different proposals',
    icon: 'ðŸ¤',
    xpReward: 100,
    criteria: {
      action: 'PROPOSAL_INTERACTION',
      count: 10,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  // Streak & Consistency
  WEEKLY_STREAK: {
    type: 'WEEKLY_STREAK',
    tier: 'SILVER',
    title: 'Weekly Streak',
    description: 'Active for 7 consecutive days',
    icon: 'ðŸ”¥',
    xpReward: 50,
    criteria: {
      action: 'STREAK',
      count: 7,
      resetInterval: 'weekly' as const
    },
    meta: {
      category: 'streak' as const
    }
  },

  MONTHLY_COMMITMENT: {
    type: 'MONTHLY_COMMITMENT',
    tier: 'GOLD',
    title: 'Monthly Commitment',
    description: 'Active for 30 consecutive days',
    icon: 'ðŸ—“ï¸',
    xpReward: 150,
    criteria: {
      action: 'STREAK',
      count: 30,
      resetInterval: 'monthly' as const
    },
    meta: {
      category: 'streak' as const
    }
  },

  QUARTERLY_DEDICATION: {
    type: 'QUARTERLY_DEDICATION',
    tier: 'PLATINUM',
    title: 'Quarterly Dedication',
    description: 'Active for 90 consecutive days',
    icon: 'ðŸ†',
    xpReward: 500,
    criteria: {
      action: 'STREAK',
      count: 90,
      resetInterval: 'monthly' as const
    },
    meta: {
      category: 'streak' as const
    }
  },

  // Community Impact
  POLL_CHAMPION: {
    type: 'POLL_CHAMPION',
    tier: 'SILVER',
    title: 'Poll Champion',
    description: 'Created a poll that received 100+ votes',
    icon: '📊',
    xpReward: 200,
    criteria: {
      action: 'POLL_VOTES',
      count: 100,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'impact' as const
    }
  },

  ELECTION_CHAMPION: {
    type: 'ELECTION_CHAMPION',
    tier: 'GOLD',
    title: 'Election Champion',
    description: 'Organized an election with 50+ participants',
    icon: '🏛️',
    xpReward: 300,
    criteria: {
      action: 'ELECTION_PARTICIPANTS',
      count: 50,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'impact' as const
    }
  },

  POPULAR_POLL: {
    type: 'POPULAR_POLL',
    tier: 'SILVER',
    title: 'Popular Poll',
    description: 'Created a poll with high engagement',
    icon: '🔥',
    xpReward: 150,
    criteria: {
      action: 'POLL_ENGAGEMENT',
      count: 10, // 10+ comments + shares
      resetInterval: 'monthly' as const
    },
    meta: {
      category: 'community' as const
    }
  },

  HIGH_STAKES_ELECTION: {
    type: 'HIGH_STAKES_ELECTION',
    tier: 'GOLD',
    title: 'High Stakes',
    description: 'Organized an election with high participation rate',
    icon: '🎯',
    xpReward: 250,
    criteria: {
      action: 'ELECTION_PARTICIPATION_RATE',
      count: 75, // 75%+ participation
      resetInterval: 'never' as const
    },
    meta: {
      category: 'impact' as const
    }
  },

  DEBATE_CHAMPION: {
    type: 'DEBATE_CHAMPION',
    tier: 'GOLD',
    title: 'Debate Champion',
    description: 'Started discussions with 50+ comment threads',
    icon: 'ðŸ’¬',
    xpReward: 250,
    criteria: {
      action: 'COMMENT_REPLY',
      count: 50,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'comment' as const
    }
  },

  TREND_SETTER: {
    type: 'TREND_SETTER',
    tier: 'SILVER',
    title: 'Trend Setter',
    description: 'Created a proposal that reached 100+ views',
    icon: 'ðŸ“ˆ',
    xpReward: 150,
    criteria: {
      action: 'PROPOSAL_VIEWS',
      count: 100,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'proposal' as const
    }
  },

  COMMUNITY_BUILDER: {
    type: 'COMMUNITY_BUILDER',
    tier: 'GOLD',
    title: 'Community Builder',
    description: 'Your proposal received 50+ signatures',
    icon: 'ðŸ‘¥',
    xpReward: 300,
    criteria: {
      action: 'PROPOSAL_SIGNATURES',
      count: 50,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'community' as const
    }
  },

  POLICY_INFLUENCER: {
    type: 'POLICY_INFLUENCER',
    tier: 'PLATINUM',
    title: 'Policy Influencer',
    description: 'Your proposal was adopted by an institution',
    icon: 'ðŸ›ï¸',
    xpReward: 1000,
    criteria: {
      action: 'PROPOSAL_ADOPTED',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'impact' as const,
      hidden: true
    }
  },

  // Candidate & Campaigning
  FIRST_CANDIDATE: {
    type: 'FIRST_CANDIDATE',
    tier: 'SILVER',
    title: 'First Campaign',
    description: 'Ran as a candidate in an election',
    icon: '🎖️',
    xpReward: 100,
    criteria: {
      action: 'BECAME_CANDIDATE',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'achievement' as const
    }
  },

  ELECTION_WINNER: {
    type: 'ELECTION_WINNER',
    tier: 'GOLD',
    title: 'Election Winner',
    description: 'Won an election',
    icon: '🏆',
    xpReward: 500,
    criteria: {
      action: 'WON_ELECTION',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'achievement' as const
    }
  },

  CAMPAIGN_LEADER: {
    type: 'CAMPAIGN_LEADER',
    tier: 'PLATINUM',
    title: 'Campaign Leader',
    description: 'Ran a successful campaign with strong support',
    icon: '👑',
    xpReward: 300,
    criteria: {
      action: 'CAMPAIGN_SUPPORT',
      count: 25, // 25+ votes or endorsements
      resetInterval: 'never' as const
    },
    meta: {
      category: 'achievement' as const
    }
  },

  RANKED_CHOICE_MASTER: {
    type: 'RANKED_CHOICE_MASTER',
    tier: 'SILVER',
    title: 'Ranked Choice Master',
    description: 'Voted using ranked choice in an election',
    icon: '🔢',
    xpReward: 75,
    criteria: {
      action: 'RANKED_VOTE',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'engagement' as const
    }
  },

  // Special Recognition
  DEMOCRACY_CHAMPION: {
    type: 'DEMOCRACY_CHAMPION',
    tier: 'DIAMOND',
    title: 'Democracy Champion',
    description: 'Active in all civic features (proposals, polls, elections)',
    icon: '🏛️',
    xpReward: 1000,
    criteria: {
      action: 'FULL_PARTICIPATION',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'achievement' as const,
      hidden: true
    }
  },

  EARLY_ADOPTER: {
    type: 'EARLY_ADOPTER',
    tier: 'GOLD',
    title: 'Early Adopter',
    description: 'Active during beta phase',
    icon: 'ðŸš€',
    xpReward: 100,
    criteria: {
      action: 'SPECIAL',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'special' as const,
      hidden: true
    }
  },

  COMMUNITY_LEADER: {
    type: 'COMMUNITY_LEADER',
    tier: 'PLATINUM',
    title: 'Community Leader',
    description: 'Top 1% of contributors',
    icon: 'ðŸ‘‘',
    xpReward: 500,
    criteria: {
      action: 'LEADERBOARD_TOP_10',
      count: 1,
      resetInterval: 'weekly' as const
    },
    meta: {
      category: 'community' as const,
      hidden: false
    }
  },

  CIVIC_CHAMPION: {
    type: 'CIVIC_CHAMPION',
    tier: 'DIAMOND',
    title: 'Civic Champion',
    description: 'Unlocked all other badges',
    icon: 'ðŸ†',
    xpReward: 2000,
    criteria: {
      action: 'ALL_BADGES',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'achievement' as const,
      hidden: true,
      secretDescription: 'Unlock all other badges to earn this prestigious award!'
    }
  },

  // Legacy badges - kept for backward compatibility
  DEDICATED_CITIZEN: {
    type: 'DEDICATED_CITIZEN',
    tier: 'GOLD',
    title: 'Dedicated Citizen',
    description: 'Consistently active in the community',
    icon: 'ðŸ…',
    xpReward: 200,
    criteria: {
      action: 'LEGACY',
      count: 1,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'achievement' as const,
      hidden: true
    }
  },

  PROPOSAL_MASTER: {
    type: 'PROPOSAL_MASTER',
    tier: 'PLATINUM',
    title: 'Proposal Master',
    description: 'Created 5+ proposals',
    icon: 'ðŸ“œ',
    xpReward: 200,
    criteria: {
      action: 'CREATE_PROPOSAL',
      count: 5,
      resetInterval: 'never' as const
    },
    meta: {
      category: 'proposal' as const,
      hidden: false
    }
  }
};
