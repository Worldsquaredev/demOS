'use client';

import { useProposalXP } from '@/hooks/useProposalXP';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/use-toast';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Zap } from 'lucide-react';

interface ProposalXPCardProps {
  proposalId: string;
  className?: string;
}

export function ProposalXPCard({ proposalId, className = '' }: ProposalXPCardProps) {
  const { xpInfo, isLoading, error, isOnCooldown } = useProposalXP();
  const [showXPEarned, setShowXPEarned] = useState<number | null>(null);
  const { toast } = useToast();

  // Show XP earned notification
  useEffect(() => {
    if (showXPEarned !== null) {
      const timer = setTimeout(() => {
        setShowXPEarned(null);
      }, 3000);
      
      return () => clearTimeout(timer);
    }
  }, [showXPEarned]);

  // Handle errors
  useEffect(() => {
    if (error) {
      toast({
        title: 'Error',
        description: 'Failed to load XP information',
        variant: 'destructive',
      });
    }
  }, [error, toast]);

  // Calculate progress percentage
  const progress = xpInfo ? Math.min(100, xpInfo.progress) : 0;
  const nextLevelXP = xpInfo?.nextLevelXP || 100;
  const xpToNextLevel = xpInfo ? nextLevelXP - (xpInfo.xp % nextLevelXP) : 0;

  if (isLoading) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle>Your Progress</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-sm text-muted-foreground mb-1">
                <span>Level</span>
                <span>XP</span>
              </div>
              <Skeleton className="h-4 w-full" />
            </div>
            <div>
              <div className="flex justify-between text-sm text-muted-foreground mb-1">
                <span>Next level in</span>
                <span>Progress</span>
              </div>
              <Skeleton className="h-4 w-full" />
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={className}>
      <CardHeader className="pb-4">
        <CardTitle className="text-lg flex items-center gap-2">
          <Zap className="h-5 w-5 text-yellow-500" />
          Your Progress
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {/* Level and XP */}
          <div>
            <div className="flex justify-between text-sm text-muted-foreground mb-1">
              <span>Level {xpInfo?.level || 1}</span>
              <span>{xpInfo?.xp || 0} XP</span>
            </div>
            <Progress value={progress} className="h-2" />
          </div>

          {/* Next level info */}
          <div>
            <div className="flex justify-between text-sm text-muted-foreground mb-1">
              <span>Next level in {xpToNextLevel} XP</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 bg-muted rounded-full overflow-hidden">
              <div 
                className="h-full bg-primary transition-all duration-500 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* XP earned notification */}
          {showXPEarned !== null && (
            <div className="p-2 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 text-sm rounded-md text-center">
              +{showXPEarned} XP Earned! 🎉
            </div>
          )}

          {/* Cooldown indicators */}
          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
            <div className={`p-2 rounded ${isOnCooldown('view') ? 'bg-muted' : ''}`}>
              <div>👁️ View</div>
              {isOnCooldown('view') && <div className="text-2xs">Cooldown</div>}
            </div>
            <div className={`p-2 rounded ${isOnCooldown('comment') ? 'bg-muted' : ''}`}>
              <div>💬 Comment</div>
              {isOnCooldown('comment') && <div className="text-2xs">Cooldown</div>}
            </div>
            <div className={`p-2 rounded ${isOnCooldown('sign') ? 'bg-muted' : ''}`}>
              <div>✍️ Sign</div>
              {isOnCooldown('sign') && <div className="text-2xs">Cooldown</div>}
            </div>
            <div className={`p-2 rounded ${isOnCooldown('create') ? 'bg-muted' : ''}`}>
              <div>✨ Create</div>
              {isOnCooldown('create') && <div className="text-2xs">Cooldown</div>}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
