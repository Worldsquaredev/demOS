'use client';

import { useProposalImpact, ImpactBadge, ImpactScoreBreakdownView } from '@/hooks/useProposalImpact';
import { Skeleton } from '@/components/ui/skeleton';
import { Info } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface ImpactScoreProps {
  proposalId: string;
  showBreakdown?: boolean;
  className?: string;
}

export function ImpactScore({ 
  proposalId, 
  showBreakdown = false,
  className = '' 
}: ImpactScoreProps) {
  const { 
    score, 
    tier, 
    loading, 
    error, 
    refresh,
    metrics,
    normalizedScores,
  } = useProposalImpact({ proposalId });
  
  if (loading) {
    return (
      <div className={`flex items-center space-x-2 ${className}`}>
        <Skeleton className="h-5 w-20 rounded-full" />
        <Skeleton className="h-4 w-4 rounded-full" />
      </div>
    );
  }
  
  if (error) {
    return (
      <div className="text-sm text-red-500">
        Failed to load impact score
      </div>
    );
  }
  
  return (
    <div className={className}>
      <div className="flex items-center space-x-2">
        <span className="text-sm font-medium text-gray-500">Impact:</span>
        <ImpactBadge score={score} />
        
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button 
                type="button" 
                className="text-gray-400 hover:text-gray-500 transition-colors"
                aria-label="Learn more about impact scores"
              >
                <Info className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-[300px]" side="top" align="center">
              <p className="text-sm">
                Impact score measures how much engagement and influence this proposal has generated.
                Higher scores indicate more views, endorsements, comments, and shares.
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      
      {showBreakdown && metrics && normalizedScores && (
        <div className="mt-4">
          <ImpactScoreBreakdownView 
            score={score}
            metrics={metrics}
            normalizedScores={normalizedScores}
          />
        </div>
      )}
    </div>
  );
}
