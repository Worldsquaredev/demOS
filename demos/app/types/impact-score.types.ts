// Define our own types to avoid direct Prisma dependencies
export type Proposal = {
  id: string;
  title: string;
  description: string;
  content: string;
  authorId: string;
  status: string;
  impactScore: number;
  impactScoreUpdatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date | null;
};

export type User = {
  id: string;
  name: string | null;
  email: string;
  totalImpactScore: number;
};

export interface ImpactScoreMetrics {
  // Core metrics
  views: number;                // Total number of views
  uniqueVisitors: number;       // Number of unique visitors
  signatures: number;           // Number of signatures
  comments: number;             // Number of comments
  shares: number;              // Number of times shared
  
  // Engagement metrics
  edits: number;               // Number of edits
  timeSpent: number;           // Total time spent (in seconds)
  returnVisitors: number;      // Number of returning visitors
  discussionDepth: number;     // Average depth of discussion threads
  completionRate: number;      // Percentage of users who viewed the entire proposal
  
  // Timestamps
  firstSeen: Date;             // When the proposal was first seen
  lastUpdated: Date;           // When the proposal was last updated
}

export interface ImpactScoreWeights {
  views: number;
  uniqueVisitors: number;
  signatures: number;
  comments: number;
  shares: number;
  edits: number;
  timeSpent: number;
  returnVisitors: number;
  discussionDepth: number;
  completionRate: number;
}

export interface ImpactScoreBreakdown {
  score: number;
  metrics: ImpactScoreMetrics;
  weights: ImpactScoreWeights;
  normalizedScores: {
    [K in keyof ImpactScoreWeights]: number;
  };
  rank?: number;
  percentile?: number;
  totalProposals?: number;
}

export type ProposalWithImpact = Omit<Proposal, 'impactScore' | 'impactScoreUpdatedAt'> & {
  impactScore: number;
  impactScoreUpdatedAt: Date | null;
  impactScoreBreakdown?: ImpactScoreBreakdown;
  impactRank?: number;
  impactPercentile?: number;
  author?: User | null;
}

export interface ImpactTier {
  min: number;
  max: number;
  label: string;
  color: string;
  description?: string;
}

export interface ImpactScoreHistoryEntry {
  id: string;
  proposalId: string;
  score: number;
  metrics: Record<string, unknown>;
  rank: number | null;
  percentile: number | null;
  createdAt: Date;
}

export interface ImpactScoreStats {
  totalProposals: number;
  averageScore: number;
  medianScore: number;
  topScores: Array<{
    proposalId: string;
    title: string;
    score: number;
    authorId: string;
    authorName: string | null;
  }>;
  scoreDistribution: Array<{
    range: string;
    count: number;
    percentage: number;
  }>;
}
