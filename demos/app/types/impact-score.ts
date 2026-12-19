import { 
  ImpactScoreMetrics, 
  ImpactScoreWeights, 
  ImpactScoreBreakdown, 
  ImpactTier,
  Proposal,
  User
} from './impact-score.types';

export * from './impact-score.types';

// Default weights for impact score calculation
export const DEFAULT_IMPACT_WEIGHTS: ImpactScoreWeights = {
  views: 0.5,
  uniqueVisitors: 1.0,
  signatures: 3.0,
  comments: 2.0,
  shares: 1.5,
  edits: 1.0,
  timeSpent: 0.01, // per second
  returnVisitors: 2.0,
  discussionDepth: 1.5,
  completionRate: 1.0,
};

// Impact tiers for display purposes
export const IMPACT_TIERS: ImpactTier[] = [
  { 
    min: 0, 
    max: 20, 
    label: 'Emerging', 
    color: '#9ca3af',
    description: 'New proposal with initial engagement'
  },
  { 
    min: 21, 
    max: 50, 
    label: 'Growing', 
    color: '#60a5fa',
    description: 'Gaining traction with the community'
  },
  { 
    min: 51, 
    max: 100, 
    label: 'Notable', 
    color: '#34d399',
    description: 'Consistently engaging the community'
  },
  { 
    min: 101, 
    max: 200, 
    label: 'Influential', 
    color: '#fbbf24',
    description: 'Making a significant impact'
  },
  { 
    min: 201, 
    max: Infinity, 
    label: 'Viral', 
    color: '#f87171',
    description: 'Exceptional engagement and reach'
  },
];

/**
 * Get the impact tier for a given score
 * @param score The impact score
 * @returns The matching impact tier
 */
export function getImpactTier(score: number): ImpactTier {
  return IMPACT_TIERS.find(tier => score >= tier.min && score <= tier.max) || IMPACT_TIERS[0];
}

/**
 * Format an impact score for display
 * @param score The impact score
 * @returns Formatted score string (e.g., "85.5")
 */
export function formatImpactScore(score: number): string {
  return score.toFixed(1);
}

/**
 * Get the progress towards the next impact tier
 * @param score The current impact score
 * @returns Progress percentage (0-100) and next tier info
 */
export function getImpactTierProgress(score: number): 
  { currentTier: ImpactTier; nextTier: ImpactTier | null; progress: number } {
  
  const currentTier = getImpactTier(score);
  const currentTierIndex = IMPACT_TIERS.indexOf(currentTier);
  
  // If already at the highest tier
  if (currentTierIndex === IMPACT_TIERS.length - 1) {
    return {
      currentTier,
      nextTier: null,
      progress: 100
    };
  }
  
  const nextTier = IMPACT_TIERS[currentTierIndex + 1];
  const range = nextTier.min - currentTier.min;
  const progress = Math.min(100, Math.max(0, (score - currentTier.min) / range * 100));
  
  return {
    currentTier,
    nextTier,
    progress
  };
}

/**
 * Get a human-readable description of what contributes to the impact score
 * @param metrics The impact score metrics
 * @param weights The weights used for calculation
 * @returns Array of contributions sorted by impact
 */
// List of metrics that have weights for contribution calculation
const WEIGHTED_METRICS: Array<keyof ImpactScoreWeights> = [
  'views',
  'uniqueVisitors',
  'signatures',
  'comments',
  'shares',
  'edits',
  'timeSpent',
  'returnVisitors',
  'discussionDepth',
  'completionRate'
];

export function getImpactContributions(
  metrics: Partial<ImpactScoreMetrics>,
  weights: ImpactScoreWeights = DEFAULT_IMPACT_WEIGHTS
): Array<{ metric: keyof ImpactScoreMetrics; contribution: number; weight: number }> {
  return WEIGHTED_METRICS
    .filter(metric => typeof metrics[metric] === 'number' && (metrics[metric] as number) > 0)
    .map(metric => ({
      metric,
      contribution: (metrics[metric] as number) * (weights[metric] || 0),
      weight: weights[metric] || 0
    }))
    .sort((a, b) => b.contribution - a.contribution);
}

export function calculateImpactScore(metricsInput: Partial<ImpactScoreMetrics>, weights: Partial<ImpactScoreWeights> = {}, proposal: Proposal): ImpactScoreBreakdown {
  // Ensure required timestamp fields are set
  const now = new Date();
    // Prepare metrics for the impact score calculation with default values
    const metrics: ImpactScoreMetrics = {
      views: metricsInput.views ?? 0,
      uniqueVisitors: metricsInput.uniqueVisitors ?? 0,
      signatures: metricsInput.signatures ?? 0,
      comments: metricsInput.comments ?? 0,
      shares: metricsInput.shares ?? 0,
      edits: metricsInput.edits ?? 0,
      timeSpent: metricsInput.timeSpent ?? 0,
      returnVisitors: metricsInput.returnVisitors ?? 0,
      discussionDepth: metricsInput.discussionDepth ?? 0,
      completionRate: metricsInput.completionRate ?? 0,
      firstSeen: metricsInput.firstSeen ?? proposal.createdAt,
      lastUpdated: metricsInput.lastUpdated ?? proposal.updatedAt,
    };
  // Use default weights where not overridden
  const effectiveWeights: ImpactScoreWeights = {
    ...DEFAULT_IMPACT_WEIGHTS,
    ...weights
  };
  
  // Use the prepared metrics
  const effectiveMetrics = metrics;
  
  // Normalize metrics (0-1 scale) for fair comparison
  const normalizedScores = {
    views: Math.min(1, effectiveMetrics.views / 1000), // Cap at 1000 views for normalization
    uniqueVisitors: Math.min(1, effectiveMetrics.uniqueVisitors / 500), // Cap at 500 unique visitors
    signatures: Math.min(1, effectiveMetrics.signatures / 100), // Cap at 100 signatures
    comments: Math.min(1, effectiveMetrics.comments / 50), // Cap at 50 comments
    shares: Math.min(1, effectiveMetrics.shares / 50), // Cap at 50 shares
    edits: Math.min(1, effectiveMetrics.edits / 20), // Cap at 20 edits
    timeSpent: Math.min(1, effectiveMetrics.timeSpent / 300), // Cap at 5 minutes (300s)
    returnVisitors: Math.min(1, effectiveMetrics.returnVisitors / 50), // Cap at 50 return visitors
    discussionDepth: Math.min(1, effectiveMetrics.discussionDepth / 5), // Cap at 5 replies per comment
    completionRate: Math.min(1, effectiveMetrics.completionRate / 1), // Already 0-1
  };
  
  // Calculate weighted score
  let weightedScore = 0;
  let totalWeight = 0;
  
  for (const [metric, value] of Object.entries(normalizedScores) as [keyof typeof normalizedScores, number][]) {
    const weight = effectiveWeights[metric];
    weightedScore += value * weight;
    totalWeight += weight;
  }
  
  // Normalize to 0-100 scale
  const normalizedScore = totalWeight > 0 ? (weightedScore / totalWeight) * 100 : 0;
  
  // Round to 2 decimal places
  const score = Math.round(normalizedScore * 100) / 100;
  
  return {
    score,
    metrics: effectiveMetrics,
    weights: effectiveWeights,
    normalizedScores
  };
}
