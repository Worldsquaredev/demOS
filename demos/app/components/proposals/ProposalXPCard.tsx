'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { useProposalXPApi } from '@/hooks/useProposalXPApi';
import { Skeleton } from '@/components/ui/skeleton';

interface ProposalXPCardProps {
  proposalId: string;
  className?: string;
}

export function ProposalXPCard({ proposalId, className = '' }: ProposalXPCardProps) {
  const { xpStats, isLoadingStats } = useProposalXPApi(proposalId);
  
  // Calculate progress to next level (simplified example)
  const currentLevel = Math.floor((xpStats?.totalXPEarned || 0) / 100);
  const currentLevelXP = currentLevel * 100;
  const nextLevelXP = (currentLevel + 1) * 100;
  const xpInCurrentLevel = (xpStats?.totalXPEarned || 0) - currentLevelXP;
  const xpToNextLevel = nextLevelXP - currentLevelXP;
  const progress = Math.min(100, Math.round((xpInCurrentLevel / xpToNextLevel) * 100));

  if (isLoadingStats) {
    return (
      <Card className={className}>
        <CardHeader>
          <Skeleton className="h-6 w-1/2" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-4 w-full mb-2" />
          <Skeleton className="h-4 w-3/4" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Your Contribution Impact</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div>
            <div className="flex justify-between text-sm font-medium mb-1">
              <span>Level {currentLevel}</span>
              <span>Level {currentLevel + 1}</span>
            </div>
            <Progress value={progress} className="h-2" />
            <div className="text-xs text-muted-foreground mt-1 text-right">
              {xpInCurrentLevel} / {xpToNextLevel} XP to next level
            </div>
          </div>
          
          <div className="grid grid-cols-2 gap-4 pt-2">
            <div>
              <div className="text-2xl font-bold">{xpStats?.totalXPEarned || 0}</div>
              <div className="text-xs text-muted-foreground">Total XP</div>
            </div>
            <div>
              <div className="text-2xl font-bold">{xpStats?.totalActivities || 0}</div>
              <div className="text-xs text-muted-foreground">Activities</div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

