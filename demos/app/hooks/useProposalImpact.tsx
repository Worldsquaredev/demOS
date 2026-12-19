'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { 
  ImpactScoreBreakdown, 
  IMPACT_TIERS, 
  getImpactTier 
} from '@/types/impact-score';

interface UseProposalImpactProps {
  proposalId: string;
  autoFetch?: boolean;
}

export interface ImpactScoreData extends ImpactScoreBreakdown {
  rank?: number;
  percentile?: number;
  totalProposals?: number;
  tier: {
    label: string;
    color: string;
    min: number;
    max: number;
  };
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  trackView: (duration?: number, completed?: boolean) => Promise<void>;
}

export function useProposalImpact({
  proposalId,
  autoFetch = true,
}: UseProposalImpactProps): ImpactScoreData {
  const { data: session } = useSession();
  const [loading, setLoading] = useState<boolean>(autoFetch);
  const [error, setError] = useState<Error | null>(null);
  const [impactData, setImpactData] = useState<{
    score: number;
    metrics: any;
    weights: any;
    normalizedScores: any;
    rank?: number;
    percentile?: number;
    totalProposals?: number;
  }>({
    score: 0,
    metrics: {},
    weights: {},
    normalizedScores: {},
  });

  const fetchImpactData = useCallback(async () => {
    if (!proposalId) return;
    
    try {
      setLoading(true);
      setError(null);
      
      const response = await fetch(`/api/proposals/${proposalId}/impact`);
      
      if (!response.ok) {
        throw new Error('Failed to fetch impact data');
      }
      
      const data = await response.json();
      setImpactData(data);
      return data;
    } catch (err) {
      console.error('Error fetching impact data:', err);
      setError(err instanceof Error ? err : new Error('An unknown error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [proposalId]);

  const trackView = useCallback(async (duration = 0, completed = false) => {
    if (!session?.user) return;
    
    try {
      await fetch(`/api/proposals/${proposalId}/impact/track-view`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ duration, completed }),
      });
      
      // Refresh impact data after tracking a view
      await fetchImpactData();
    } catch (err) {
      console.error('Error tracking view:', err);
    }
  }, [proposalId, session?.user, fetchImpactData]);

  // Auto-fetch impact data when component mounts or proposalId changes
  useEffect(() => {
    if (autoFetch) {
      fetchImpactData();
    }
  }, [proposalId, autoFetch, fetchImpactData]);

  // Calculate impact tier
  const tier = getImpactTier(impactData.score);

  return {
    ...impactData,
    tier,
    loading,
    error,
    refresh: fetchImpactData,
    trackView,
  };
}

// Hook to get impact tier information
export function useImpactTier(score: number) {
  return getImpactTier(score);
}

// Component props for impact display
interface ImpactBadgeProps {
  score: number;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

export function ImpactBadge({
  score,
  size = 'md',
  showLabel = true,
  className = '',
}: ImpactBadgeProps) {
  const tier = getImpactTier(score);
  
  const sizeClasses = {
    sm: 'text-xs px-2 py-0.5',
    md: 'text-sm px-2.5 py-1',
    lg: 'text-base px-3 py-1.5',
  }[size];
  
  return (
    <div 
      className={`inline-flex items-center rounded-full font-medium ${sizeClasses} ${className}`}
      style={{ backgroundColor: `${tier.color}20`, color: tier.color }}
      title={`Impact: ${tier.label} (${score.toFixed(1)})`}
    >
      <span 
        className="w-2 h-2 rounded-full mr-1.5" 
        style={{ backgroundColor: tier.color }}
      />
      {showLabel && (
        <span>{tier.label}</span>
      )}
    </div>
  );
}

// Component to display impact score with breakdown
interface ImpactScoreBreakdownProps {
  score: number;
  metrics: Record<string, any>;
  normalizedScores: Record<string, number>;
  className?: string;
}

export function ImpactScoreBreakdownView({
  score,
  metrics,
  normalizedScores,
  className = '',
}: ImpactScoreBreakdownProps) {
  const tier = getImpactTier(score);
  
  const metricsList = [
    { label: 'Views', key: 'views', value: metrics.views, normalized: normalizedScores.views },
    { label: 'Unique Visitors', key: 'uniqueVisitors', value: metrics.uniqueVisitors, normalized: normalizedScores.uniqueVisitors },
    { label: 'Signatures', key: 'signatures', value: metrics.signatures, normalized: normalizedScores.signatures },
    { label: 'Comments', key: 'comments', value: metrics.comments, normalized: normalizedScores.comments },
    { label: 'Shares', key: 'shares', value: metrics.shares, normalized: normalizedScores.shares },
    { label: 'Edits', key: 'edits', value: metrics.edits, normalized: normalizedScores.edits },
    { label: 'Avg. Time Spent', key: 'timeSpent', value: metrics.timeSpent, normalized: normalizedScores.timeSpent, format: (v: number) => `${Math.round(v / 60)}m ${Math.round(v % 60)}s` },
    { label: 'Return Visitors', key: 'returnVisitors', value: metrics.returnVisitors, normalized: normalizedScores.returnVisitors },
    { label: 'Discussion Depth', key: 'discussionDepth', value: metrics.discussionDepth, normalized: normalizedScores.discussionDepth, format: (v: number) => v.toFixed(1) },
    { label: 'Completion Rate', key: 'completionRate', value: metrics.completionRate, normalized: normalizedScores.completionRate, format: (v: number) => `${Math.round(v * 100)}%` },
  ];
  
  return (
    <div className={`bg-white rounded-lg shadow-sm border border-gray-100 overflow-hidden ${className}`}>
      <div className="p-4 border-b border-gray-100">
        <div className="flex items-center justify-between">
          <h3 className="font-medium text-gray-900">Impact Score</h3>
          <ImpactBadge score={score} />
        </div>
        
        <div className="mt-2">
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div 
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.min(100, (score / tier.max) * 100)}%`,
                backgroundColor: tier.color,
              }}
            />
          </div>
          <div className="mt-1 flex justify-between text-xs text-gray-500">
            <span>0</span>
            <span>{tier.label}</span>
            <span>{tier.max === Infinity ? '∞' : tier.max}</span>
          </div>
        </div>
      </div>
      
      <div className="divide-y divide-gray-100">
        {metricsList.map(({ label, key, value, normalized, format }) => (
          <div key={key} className="px-4 py-3 flex justify-between items-center">
            <span className="text-sm text-gray-600">{label}</span>
            <div className="flex items-center">
              <span className="text-sm font-medium text-gray-900 mr-2">
                {format ? format(value) : value}
              </span>
              <div className="w-16 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div 
                  className="h-full rounded-full"
                  style={{
                    width: `${normalized * 100}%`,
                    backgroundColor: tier.color,
                  }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
