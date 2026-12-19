import { ActivityType, Proposal } from './gamification.types';
import hybridStorage from '../hybrid-storage';
import { proposalStorage } from '../hybrid-storage-proposal';
import { v4 as uuidv4 } from 'uuid';
// TODO: Replace legacy Prisma logic with decentralized storage implementation.

// Define the transaction type for Prisma
// TODO: Replace Transaction type with decentralized storage interface.

// Define the impact score history model
export interface ImpactScoreHistory {
  id: string;
  proposalId: string;
  score: number;
  change: number;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  proposal: Proposal;
}

// Define the impact score calculation result
interface ImpactScoreResult {
  score: number;
  metrics: {
    // Engagement metrics
    totalViews: number;
    completedViews: number;
    totalViewDuration: number;
    totalSignatures: number;
    totalComments: number;
    totalCommentLength: number;
    totalReplies: number;
    totalShares: number;
    totalEdits: number;
    
    // Unique engagers
    uniqueViewers: number;
    uniqueCommenters: number;
    uniqueVoters: number;
    
    // Content metrics
    contentLength: number;
    wordCount: number;
    tagCount: number;
    
    // Author metrics
    authorLevel: number;
    authorReputation: number;
    
    // Time-based metrics
    ageInDays: number;
    recencyFactor: number;
  };
}

type ImpactScoreWeights = {
  [key in ActivityType]?: number;
} & {
  // Base weights
  VIEW_WEIGHT: number;
  COMPLETED_VIEW_WEIGHT: number;
  SIGNATURE_WEIGHT: number;
  COMMENT_WEIGHT: number;
  FIRST_COMMENT_WEIGHT: number;
  REPLY_WEIGHT: number;
  SHARE_WEIGHT: number;
  EDIT_WEIGHT: number;
  
  // Content quality
  CONTENT_LENGTH_WEIGHT: number;
  WORD_COUNT_WEIGHT: number;
  TAG_COUNT_WEIGHT: number;
  
  // Author reputation
  AUTHOR_REPUTATION_WEIGHT: number;
  AUTHOR_LEVEL_MULTIPLIER: number;
  
  // Time-based
  RECENCY_DECAY: number; // Per day
  
  // Thresholds
  MIN_VIEW_DURATION: number; // in seconds
  MIN_WORD_COUNT: number;
  MIN_TAG_COUNT: number;
  
  // Diminishing returns
  MAX_EDITS: number;
  MAX_VIEWS: number;
  MAX_COMMENTS: number;
};

const DEFAULT_WEIGHTS: ImpactScoreWeights = {
  // Activity type weights
  [ActivityType.VIEWED_PROPOSAL]: 0.1,
  [ActivityType.VIEWED_PROPOSAL + '_COMPLETED']: 0.5, // Higher weight for completed views
  [ActivityType.SIGNED_PROPOSAL]: 2.0,
  [ActivityType.CREATED_PROPOSAL]: 10.0, // Higher base score for creating a proposal
  [ActivityType.COMMENTED_ON_PROPOSAL]: 1.5,
  [ActivityType.FIRST_COMMENT_ON_PROPOSAL]: 3.0,
  [ActivityType.EDITED_PROPOSAL]: 1.0,
  [ActivityType.SHARED_PROPOSAL]: 2.5,
  
  // Engagement weights
  VIEW_WEIGHT: 0.1,
  COMPLETED_VIEW_WEIGHT: 0.5, // Higher weight for completed views
  SIGNATURE_WEIGHT: 2.0,
  COMMENT_WEIGHT: 1.5,
  FIRST_COMMENT_WEIGHT: 3.0,
  REPLY_WEIGHT: 1.8, // Slightly higher than regular comments
  SHARE_WEIGHT: 2.5,
  EDIT_WEIGHT: 1.0,
  
  // Content quality weights
  CONTENT_LENGTH_WEIGHT: 0.001, // Per character
  WORD_COUNT_WEIGHT: 0.1, // Per word
  TAG_COUNT_WEIGHT: 0.5, // Per tag
  
  // Author reputation
  AUTHOR_REPUTATION_WEIGHT: 0.5, // 0-1 multiplier based on author's level/XP
  AUTHOR_LEVEL_MULTIPLIER: 0.01, // 1% increase per author level
  
  // Time-based weights
  RECENCY_DECAY: 0.005, // 0.5% decay per day (slower decay)
  
  // Engagement thresholds
  MIN_VIEW_DURATION: 30, // 30 seconds minimum to count as an engaged view
  MIN_WORD_COUNT: 50, // Minimum words for quality content
  MIN_TAG_COUNT: 2, // Minimum tags for better categorization
  
  // Diminishing returns
  MAX_EDITS: 10, // Cap on number of edits that count
  MAX_VIEWS: 1000, // Cap on number of views that count
  MAX_COMMENTS: 100 // Cap on number of comments that count
};

class ImpactScoreService {
  /**
   * Calculate the impact score for a proposal based on its activities
   * @param proposalId - The ID of the proposal to calculate the score for
   * @returns A promise that resolves to the calculated impact score
   * @throws {Error} If the proposal is not found or there's an error calculating the score
   */
  async calculateProposalImpactScore(proposalId: string): Promise<ImpactScoreResult> {
    if (!proposalId) {
      throw new Error('Proposal ID is required');
    }
    
    // Related collections come from SignedObject queries — the prisma
    // `include` tree is replaced by filtered reads. comments/shares/
    // edits are unmigrated object types → empty until those seams exist.
    const related = async (type: string, field: string) =>
      ((await hybridStorage.query<any>({ type })) as any[])
        .map(o => o.data ?? o)
        .filter((x: any) => x[field] === proposalId);
    // Views/comments/shares key their target as `targetId`; signatures
    // use `proposalId` — matching the fields the writers actually store.
    const [views, signatures, comments, shares] = await Promise.all([
      related('proposalView', 'targetId'),
      related('proposalSignature', 'proposalId'),
      related('comment', 'targetId'),
      related('share', 'targetId'),
    ]);

    const base = await proposalStorage.get(proposalId);
    const proposal: any = base && {
      ...base,
      views: views.filter((v: any) => (v.duration ?? 0) >= DEFAULT_WEIGHTS.MIN_VIEW_DURATION)
        .sort((a: any, b: any) => (b.viewedAt ?? '').localeCompare(a.viewedAt ?? ''))
        .slice(0, DEFAULT_WEIGHTS.MAX_VIEWS),
      signatures: signatures.sort((a: any, b: any) => (b.signedAt ?? '').localeCompare(a.signedAt ?? '')),
      comments: comments.slice(0, DEFAULT_WEIGHTS.MAX_COMMENTS).map((c: any) => ({ ...c, replies: c.replies ?? [] })),
      shares: shares.slice(0, 100),
      edits: [] as any[], // edits unmigrated
      author: base.author ? { ...base.author, _count: { proposals: 0, comments: 0, signatures: 0 } } : null,
    };

    // (prisma `include` tree removed — related reads above)


    if (!proposal) {
      throw new Error('Proposal not found');
    }

    // Initialize metrics
    const metrics = {
      totalViews: 0,
      completedViews: 0,
      totalViewDuration: 0,
      totalSignatures: 0,
      totalComments: 0,
      totalCommentLength: 0,
      totalReplies: 0,
      totalShares: 0,
      totalEdits: 0,
      uniqueViewers: new Set<string>(),
      uniqueCommenters: new Set<string>(),
      uniqueVoters: new Set<string>(),
      contentLength: proposal.content?.length || 0,
      wordCount: proposal.content ? proposal.content.split(/\s+/).length : 0,
      tagCount: proposal.tags?.length || 0,
      authorLevel: proposal.author?.level || 1,
      authorReputation: 0,
      ageInDays: 0,
      recencyFactor: 0
    };

    const now = new Date();
    
    // Calculate age of proposal in days. createdAt is stored as an ISO
    // string by the proposal routes — a Date object would crash here.
    const createdAtMs = new Date(proposal.createdAt).getTime();
    metrics.ageInDays = Math.ceil(
      (now.getTime() - (Number.isFinite(createdAtMs) ? createdAtMs : now.getTime())) / (1000 * 60 * 60 * 24)
    );
    
    // Calculate recency factor (1.0 for new, decreasing over time, min 0.1)
    metrics.recencyFactor = Math.max(0.1, 1 - (metrics.ageInDays * DEFAULT_WEIGHTS.RECENCY_DECAY));
    
    // Process views
    metrics.totalViews = proposal.views.length;
    metrics.completedViews = proposal.views.filter((v: { completed: boolean }) => v.completed).length;
    metrics.totalViewDuration = proposal.views.reduce(
      (sum: number, v: { duration?: number }) => sum + (v.duration || 0), 
      0
    );
    proposal.views.forEach((v: { userId?: string }) => 
      v.userId && metrics.uniqueViewers.add(v.userId)
    );
    
    // Process signatures
    metrics.totalSignatures = proposal.signatures.length;
    proposal.signatures.forEach((s: { userId?: string }) => 
      s.userId && metrics.uniqueVoters.add(s.userId)
    );
    
    // Process comments and replies
    metrics.totalComments = proposal.comments.length;
    proposal.comments.forEach((comment: { 
      content?: string; 
      userId?: string; 
      replies?: Array<{ content?: string; userId?: string }> 
    }) => {
      metrics.totalCommentLength += comment.content?.length || 0;
      if (comment.userId) {
        metrics.uniqueCommenters.add(comment.userId);
      }
      
      // Process replies
      if (comment.replies?.length) {
        metrics.totalReplies += comment.replies.length;
        comment.replies.forEach((reply: { content?: string; userId?: string }) => {
          metrics.totalCommentLength += reply.content?.length || 0;
          if (reply.userId) {
            metrics.uniqueCommenters.add(reply.userId);
          }
        });
      }
    });
    
    // Process shares and edits
    metrics.totalShares = proposal.shares.length;
    metrics.totalEdits = proposal.edits.length;
    
    // Calculate author reputation (0.5 to 2.0 multiplier)
    const authorActivity = proposal.author?._count || { proposals: 0, comments: 0, signatures: 0 };
    metrics.authorReputation = 0.5 + 
      (metrics.authorLevel * DEFAULT_WEIGHTS.AUTHOR_LEVEL_MULTIPLIER) + 
      (Math.min(authorActivity.proposals, 50) / 50) * 0.3 + // Up to 0.3 from proposals
      (Math.min(authorActivity.comments, 100) / 100) * 0.1 + // Up to 0.1 from comments
      (Math.min(authorActivity.signatures, 100) / 100) * 0.1; // Up to 0.1 from signatures
    
    // Cap reputation between 0.5 and 2.0
    metrics.authorReputation = Math.min(Math.max(metrics.authorReputation, 0.5), 2.0);
    
    // Calculate content quality score (0.5 to 1.5 multiplier)
    const contentQuality = Math.min(
      1.5,
      0.5 + // Base quality
      (Math.min(metrics.wordCount, 2000) / 2000) * 0.5 + // Up to 0.5 from content length
      (Math.min(metrics.tagCount, 5) / 5) * 0.5 // Up to 0.5 from tags
    );
    
    // Calculate engagement score components with diminishing returns
    const viewScore = Math.min(
      metrics.totalViews * DEFAULT_WEIGHTS.VIEW_WEIGHT + 
      metrics.completedViews * DEFAULT_WEIGHTS.COMPLETED_VIEW_WEIGHT,
      DEFAULT_WEIGHTS.MAX_VIEWS * DEFAULT_WEIGHTS.VIEW_WEIGHT
    );
    
    const signatureScore = metrics.totalSignatures * DEFAULT_WEIGHTS.SIGNATURE_WEIGHT;
    
    const commentScore = Math.min(
      metrics.totalComments * DEFAULT_WEIGHTS.COMMENT_WEIGHT +
      (metrics.totalComments > 0 ? DEFAULT_WEIGHTS.FIRST_COMMENT_WEIGHT : 0) +
      metrics.totalReplies * DEFAULT_WEIGHTS.REPLY_WEIGHT,
      DEFAULT_WEIGHTS.MAX_COMMENTS * DEFAULT_WEIGHTS.COMMENT_WEIGHT
    );
    
    const shareScore = metrics.totalShares * DEFAULT_WEIGHTS.SHARE_WEIGHT;
    const editScore = Math.min(
      metrics.totalEdits * DEFAULT_WEIGHTS.EDIT_WEIGHT,
      DEFAULT_WEIGHTS.MAX_EDITS * DEFAULT_WEIGHTS.EDIT_WEIGHT
    );
    
    // Calculate base score
    const baseScore = viewScore + signatureScore + commentScore + shareScore + editScore;
    
    // Apply content quality and author reputation
    const adjustedScore = baseScore * contentQuality * metrics.authorReputation * metrics.recencyFactor;
    
    // Apply non-linear scaling to prevent score inflation
    const finalScore = Math.log1p(adjustedScore) * 10;
    
    // Ensure score is within reasonable bounds
    const normalizedScore = Math.max(0, Math.min(finalScore, 1000));
    
    return {
      score: parseFloat(normalizedScore.toFixed(2)),
      metrics: {
        ...metrics,
        uniqueViewers: metrics.uniqueViewers.size,
        uniqueCommenters: metrics.uniqueCommenters.size,
        uniqueVoters: metrics.uniqueVoters.size,
        authorReputation: parseFloat(metrics.authorReputation.toFixed(2)),
        recencyFactor: parseFloat(metrics.recencyFactor.toFixed(2))
      }
    };
  }

  /**
   * Update the impact score for a proposal and log the change
   * @param proposalId - The ID of the proposal to update
   * @param reason - The reason for the score update (e.g., 'NEW_SIGNATURE', 'NEW_COMMENT')
   * @param metadata - Additional metadata about the update
   * @returns A promise that resolves to the updated proposal
   * @throws {Error} If the proposal is not found or there's an error updating the score
   */
  async updateProposalImpactScore(
    proposalId: string, 
    reason: string, 
    metadata: Record<string, any> = {}
  ): Promise<{ proposal: Proposal; metrics: ImpactScoreResult['metrics'] }> {
    if (!proposalId) {
      throw new Error('Proposal ID is required');
    }
    
    if (!reason) {
      throw new Error('Reason is required for score updates');
    }
    
    // Calculate the new score and metrics
    const result = await this.calculateProposalImpactScore(proposalId);
    
    // Score + metrics live on the proposal object; history entries are
    // 'impactScoreHistory' objects. Read-modify-write replaces $transaction.
    const current = await proposalStorage.get(proposalId);
    if (!current) {
      throw new Error('Proposal not found');
    }

    const change = result.score - (current.impactScore || 0);
    const now = new Date();

    const hoursSinceLastUpdate = current.impactScoreUpdatedAt
      ? (now.getTime() - new Date(current.impactScoreUpdatedAt).getTime()) / (1000 * 60 * 60)
      : 24;

    const meaningfulChange = Math.abs(change) > 0.01;
    const shouldUpdate = meaningfulChange || hoursSinceLastUpdate >= 24;

    if (shouldUpdate) {
      const { cid, ...data } = current;
      const updatedProposal = {
        ...data,
        impactScore: result.score,
        impactScoreUpdatedAt: now.toISOString(),
        metrics: {
          totalViews: result.metrics.totalViews,
          totalSignatures: result.metrics.totalSignatures,
          totalComments: result.metrics.totalComments,
          totalShares: result.metrics.totalShares,
          lastActivityAt: now.toISOString(),
        },
      };
      await proposalStorage.put(proposalId, updatedProposal);

      await hybridStorage.store({
        type: 'impactScoreHistory',
        id: uuidv4(),
        proposalId,
        score: result.score,
        change,
        reason,
        metadata: {
          ...metadata,
          metrics: result.metrics,
          previousScore: current.impactScore,
          timeSinceLastUpdate: `${hoursSinceLastUpdate.toFixed(1)} hours`,
        },
        createdAt: now.toISOString(),
      });

      return {
        proposal: updatedProposal,
        metrics: result.metrics
      };
    }

    return {
      proposal: current,
      metrics: result.metrics
    };
  }

  /**
   * Update an election's impact score. Uses the same related-engagement
   * counting as proposals (views, comments, shares — votes as the
   * 'signature' analog) and the same impactScoreHistory audit trail.
   */
  async updateElectionImpactScore(
    electionId: string,
    reason: string,
    metadata: Record<string, any> = {}
  ) {
    return this.updateEntityImpactScore('election', electionId, reason, metadata);
  }

  /** Same as updateElectionImpactScore but for polls. */
  async updatePollImpactScore(
    pollId: string,
    reason: string,
    metadata: Record<string, any> = {}
  ) {
    return this.updateEntityImpactScore('poll', pollId, reason, metadata);
  }

  /**
   * Generic entity impact update: counts engagement objects related to
   * the entity, recomputes a bounded score, writes history. Elections
   * and polls share the same engagement shape as proposals.
   */
  private async updateEntityImpactScore(
    entityType: 'election' | 'poll',
    entityId: string,
    reason: string,
    metadata: Record<string, any>
  ) {
    if (!entityId) throw new Error(`${entityType} ID is required`);
    if (!reason) throw new Error('Reason is required for score updates');

    const related = async (type: string) =>
      ((await hybridStorage.query<any>({ type })) as any[])
        .map(o => o.data ?? o)
        .filter((x: any) => x[`${entityType}Id`] === entityId || x.targetId === entityId);

    const [views, votes, comments, shares] = await Promise.all([
      related(`${entityType}View`),
      related(`${entityType === 'election' ? 'election-vote' : 'poll-vote'}`),
      related('comment'),
      related('share'),
    ]);

    const metrics = {
      totalViews: views.length,
      totalSignatures: votes.length,
      totalComments: comments.length,
      totalShares: shares.length,
    };
    const score = Math.min(100,
      metrics.totalViews * 2 + metrics.totalSignatures * 5 +
      metrics.totalComments * 8 + metrics.totalShares * 10
    );

    const entity = (await hybridStorage.query<any>(entityType))
      .map((o: any) => o.data ?? o)
      .find((x: any) => x.id === entityId);
    if (!entity) throw new Error(`${entityType} not found`);

    const previousScore = entity.impactScore || 0;
    const change = score - previousScore;
    const now = new Date();
    const updated = {
      ...entity,
      impactScore: score,
      impactScoreUpdatedAt: now.toISOString(),
      metrics: { ...metrics, lastActivityAt: now.toISOString() },
    };
    await hybridStorage.store({ ...updated, type: entityType, authorId: entity.authorId ?? entity.userId });

    await hybridStorage.store({
      type: 'impactScoreHistory',
      id: uuidv4(),
      [`${entityType}Id`]: entityId,
      entityType,
      score,
      change,
      reason,
      metadata: { ...metadata, metrics, previousScore },
      createdAt: now.toISOString(),
    });

    return { [entityType]: updated, metrics };
  }

  /**
   * Get the impact score trend for a proposal over time
   * @param proposalId - The ID of the proposal to get the trend for
   * @param days - Number of days of history to retrieve (default: 30)
   * @returns A promise that resolves to an array of impact score history entries
   * @throws {Error} If the proposal ID is invalid or there's an error fetching the trend
   */
  async getImpactScoreTrend(
    proposalId: string, 
    days: number = 30
  ): Promise<Array<{
    score: number;
    change: number;
    reason: string | null;
    createdAt: Date;
    metrics?: {
      totalViews: number;
      totalSignatures: number;
      totalComments: number;
      totalShares: number;
      uniqueEngagers: number;
    };
  }>> {
    if (!proposalId) {
      throw new Error('Proposal ID is required');
    }
    
    if (days <= 0) {
      throw new Error('Days must be a positive number');
    }
    
    // Get the history with metadata
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const history = ((await hybridStorage.query<any>({ type: 'impactScoreHistory' })) as any[])
      .map(o => o.data ?? o)
      .filter((h: any) => h.proposalId === proposalId && new Date(h.createdAt).getTime() >= cutoff)
      .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    
    // Process the history to include metrics
    return history.map((entry: {
      score: number;
      change: number;
      reason: string | null;
      createdAt: Date;
      metadata?: {
        metrics?: {
          totalViews?: number;
          totalSignatures?: number;
          totalComments?: number;
          totalShares?: number;
          uniqueViewers?: number;
          uniqueCommenters?: number;
          uniqueVoters?: number;
        };
      };
    }) => ({
      score: entry.score,
      change: entry.change,
      reason: entry.reason,
      createdAt: entry.createdAt,
      metrics: entry.metadata?.metrics ? {
        totalViews: entry.metadata.metrics.totalViews || 0,
        totalSignatures: entry.metadata.metrics.totalSignatures || 0,
        totalComments: entry.metadata.metrics.totalComments || 0,
        totalShares: entry.metadata.metrics.totalShares || 0,
        uniqueEngagers: Math.max(
          entry.metadata.metrics.uniqueViewers || 0,
          entry.metadata.metrics.uniqueCommenters || 0,
          entry.metadata.metrics.uniqueVoters || 0
        ),
      } : undefined,
    }));
  }
}

export const impactScoreService = new ImpactScoreService();
