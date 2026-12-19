import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Activity, Info } from 'lucide-react';
import { useActivities } from '@/hooks/useGamification';
import { formatDistanceToNow } from 'date-fns';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

export function ActivityFeed() {
  const { activities = [], loading = false } = useActivities();

  const getActivityIcon = (activityType: string) => {
    switch (activityType) {
      case 'SIGNED_PROPOSAL':
        return '✅';
      case 'CREATED_PROPOSAL':
        return '✨';
      case 'COMMENTED':
        return '💬';
      case 'DAILY_VISIT':
        return '📅';
      case 'COMPLETED_GOAL':
        return '🏆';
      case 'ACHIEVED_STREAK':
        return '🔥';
      case 'INVITED_FRIEND':
        return '👥';
      case 'SHARED_PROPOSAL':
        return '📤';
      case 'VERIFIED_IDENTITY':
        return '🆔';
      case 'COMPLETED_PROFILE':
        return '👤';
      default:
        return '📝';
    }
  };

  const getActivityText = (activity: any) => {
    const { activityType, metadata } = activity;
    const baseText = {
      text: '',
      xp: 0,
    };

    switch (activityType) {
      case 'SIGNED_PROPOSAL':
        return {
          text: `Endorsed proposal "${metadata?.proposalTitle || 'a proposal'}"`,
          xp: 50,
        };
      case 'CREATED_PROPOSAL':
        return {
          text: `Created a new proposal "${metadata?.proposalTitle || ''}"`,
          xp: 100,
        };
      case 'COMMENTED':
        return {
          text: `Commented on "${metadata?.proposalTitle || 'a discussion'}"`,
          xp: 20,
        };
      case 'DAILY_VISIT':
        return {
          text: 'Daily visit',
          xp: 10,
        };
      case 'COMPLETED_GOAL':
        return {
          text: `Completed goal: ${metadata?.goalTitle || 'A personal goal'}`,
          xp: metadata?.xpEarned || 50,
        };
      case 'ACHIEVED_STREAK':
        return {
          text: `Achieved a ${metadata?.days || 0}-day streak!`,
          xp: metadata?.xpEarned || 25,
        };
      case 'INVITED_FRIEND':
        return {
          text: 'Invited a friend to join',
          xp: 50,
        };
      case 'SHARED_PROPOSAL':
        return {
          text: `Shared proposal "${metadata?.proposalTitle || ''}"`,
          xp: 25,
        };
      case 'VERIFIED_IDENTITY':
        return {
          text: 'Verified identity',
          xp: 100,
        };
      case 'COMPLETED_PROFILE':
        return {
          text: 'Completed profile setup',
          xp: 50,
        };
      default:
        return {
          text: 'Completed an activity',
          xp: 10,
        };
    }
  };

  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-blue-500" />
          <span>Recent Activity</span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button className="text-muted-foreground hover:text-foreground">
                  <Info className="h-4 w-4" />
                  <span className="sr-only">Learn about activities</span>
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                <p>
                  Your recent activities and contributions to the platform. Earn XP for being active!
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {loading ? (
            // Loading skeleton
            [...Array(5)].map((_, i) => (
              <div key={i} className="flex items-start gap-3">
                <Skeleton className="h-8 w-8 rounded-full" />
                <div className="flex-1 space-y-1">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))
          ) : (
            <div className="py-4 text-center text-sm text-muted-foreground">
              No activities yet. Start engaging with the platform to see your activity here!
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
