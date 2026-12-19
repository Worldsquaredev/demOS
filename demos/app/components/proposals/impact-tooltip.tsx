'use client';

import { useState, useEffect } from 'react';
import { useProposalImpact } from '@/hooks/useProposalImpact';
import { Skeleton } from '@/components/ui/skeleton';
import { Info } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface ImpactTooltipProps {
  proposalId: string;
  children: React.ReactNode;
  className?: string;
}

export function ImpactTooltip({ 
  proposalId, 
  children,
  className = '' 
}: ImpactTooltipProps) {
  const { 
    score, 
    tier, 
    loading, 
    rank, 
    totalProposals,
    percentile,
  } = useProposalImpact({ proposalId });
  
  const [isOpen, setIsOpen] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  
  // Only load impact data when the tooltip is opened
  useEffect(() => {
    if (isOpen && !hasLoaded) {
      setHasLoaded(true);
    }
  }, [isOpen, hasLoaded]);
  
  const renderContent = () => {
    if (loading || !hasLoaded) {
      return (
        <div className="p-2">
          <Skeleton className="h-4 w-24 mb-2" />
          <div className="space-y-1">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        </div>
      );
    }
    
    return (
      <div className="max-w-[240px] p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-gray-700">Impact Score</span>
          <span 
            className="text-sm font-semibold px-2 py-0.5 rounded-full"
            style={{ 
              backgroundColor: `${tier.color}20`,
              color: tier.color,
            }}
          >
            {score.toFixed(1)}
          </span>
        </div>
        
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-gray-500">Tier</span>
            <span className="font-medium">{tier.label}</span>
          </div>
          
          {typeof rank === 'number' && totalProposals && (
            <div className="flex justify-between text-xs">
              <span className="text-gray-500">Rank</span>
              <span className="font-medium">
                #{rank} of {totalProposals}
                {typeof percentile === 'number' && ` (Top ${percentile}%)`}
              </span>
            </div>
          )}
          
          <div className="pt-1 mt-1 border-t border-gray-100">
            <p className="text-xs text-gray-500">
              Based on engagement, endorsements, and discussions.
            </p>
          </div>
        </div>
      </div>
    );
  };
  
  return (
    <TooltipProvider>
      <Tooltip open={isOpen} onOpenChange={setIsOpen}>
        <TooltipTrigger asChild>
          <span className={className}>
            {children}
          </span>
        </TooltipTrigger>
        <TooltipContent 
          className="p-0 border border-gray-200 shadow-lg rounded-lg overflow-hidden"
          side="top"
          align="start"
        >
          {renderContent()}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
