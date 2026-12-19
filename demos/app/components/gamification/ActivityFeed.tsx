import React from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { formatDistanceToNow } from 'date-fns';
import { CheckCircle, MessageSquare, FileText, Zap, Award, UserPlus, Share2, Check, Star } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ActivityFeedProps {
  activities: Array<{
    id: string;
    type: string;
    description: string;
    xpEarned: number;
    timestamp: Date;
    metadata: Record<string, any>;
  }>;
  loading: boolean;
  error?: string | null;
  limit?: number;
  className?: string;
}

const activityIcons: Record<string, React.ReactNode> = {
  SIGNED_PROPOSAL: <CheckCircle className="h-4 w-4" />,
  CREATED_PROPOSAL: <FileText className="h-4 w-4" />,
  COMMENTED: <MessageSquare className="h-4 w-4" />,
  DAILY_VISIT: <Zap className="h-4 w-4" />,
  COMPLETED_GOAL: <Check className="h-4 w-4" />,
  ACHIEVED_STREAK: <Zap className="h-4 w-4" />,
  INVITED_FRIEND: <UserPlus className="h-4 w-4" />,
  SHARED_PROPOSAL: <Share2 className="h-4 w-4" />,
  VERIFIED_IDENTITY: <Check className="h-4 w-4" />,
  COMPLETED_PROFILE: <UserPlus className="h-4 w-4" />,
  BADGE_EARNED: <Award className="h-4 w-4" />,
  LEVEL_UP: <Star className="h-4 w-4" />,
};

const activityColors: Record<string, string> = {
  SIGNED_PROPOSAL: 'text-green-500 bg-green-50',
  CREATED_PROPOSAL: 'text-blue-500 bg-blue-50',
  COMMENTED: 'text-purple-500 bg-purple-50',
  DAILY_VISIT: 'text-amber-500 bg-amber-50',
  COMPLETED_GOAL: 'text-emerald-500 bg-emerald-50',
  ACHIEVED_STREAK: 'text-rose-500 bg-rose-50',
  INVITED_FRIEND: 'text-cyan-500 bg-cyan-50',
  SHARED_PROPOSAL: 'text-indigo-500 bg-indigo-50',
  VERIFIED_IDENTITY: 'text-teal-500 bg-teal-50',
  COMPLETED_PROFILE: 'text-sky-500 bg-sky-50',
  BADGE_EARNED: 'text-yellow-500 bg-yellow-50',
  LEVEL_UP: 'text-purple-500 bg-purple-50',
};

const formatActivityMessage = (activity: any) => {
  const { type, description, metadata } = activity;
  
  switch (type) {
    case 'SIGNED_PROPOSAL':
      return `Endorsed proposal: ${metadata?.proposalTitle || 'a proposal'}`;
    case 'CREATED_PROPOSAL':
      return `Created proposal: ${metadata?.proposalTitle || 'a new proposal'}`;
    case 'COMMENTED':
      return 'Left a comment';
    case 'DAILY_VISIT':
      return 'Visited the platform';
    case 'COMPLETED_GOAL':
      return `Completed goal: ${metadata?.goalTitle || 'a personal goal'}`;
    case 'ACHIEVED_STREAK':
      return `Achieved ${metadata?.streakDays || 'a'} day streak!`;
    case 'INVITED_FRIEND':
      return 'Invited a friend to join';
    case 'SHARED_PROPOSAL':
      return `Shared ${metadata?.proposalTitle ? `"${metadata.proposalTitle}"` : 'a proposal'}`;
    case 'VERIFIED_IDENTITY':
      return 'Verified their identity';
    case 'COMPLETED_PROFILE':
      return 'Completed their profile';
    case 'BADGE_EARNED':
      return `Earned badge: ${metadata?.badgeName || 'a new badge'}`;
    case 'LEVEL_UP':
      return `Reached level ${metadata?.newLevel || 'up'}`;
    default:
      return description || 'Completed an activity';
  }
};

export function ActivityFeed({ activities, loading, error, limit = 5, className = '' }: ActivityFeedProps) {
  const displayActivities = activities.slice(0, limit);

  if (loading) {
    return (
      <div className={cn('space-y-4', className)}>
        {[...Array(limit)].map((_, i) => (
          <div key={i} className="flex items-start gap-3">
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="flex-1 space-y-1">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!displayActivities || displayActivities.length === 0) {
    return (
      <div className={cn('flex flex-col items-center justify-center py-8 text-center', className)}>
        <div className="rounded-full bg-muted p-3 mb-3">
          <Zap className="h-6 w-6 text-muted-foreground" />
        </div>
        <h3 className="text-lg font-medium">No activity yet</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          Complete actions to see your activity history here.
        </p>
      </div>
    );
  }

  return (
    <div className={cn('space-y-4', className)}>
      {displayActivities.map((activity) => (
        <div key={activity.id} className="flex items-start gap-3 group">
          <div
            className={cn(
              'flex-shrink-0 flex items-center justify-center h-8 w-8 rounded-full',
              activityColors[activity.type] || 'bg-muted text-muted-foreground'
            )}
          >
            {activityIcons[activity.type] || <Zap className="h-4 w-4" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium leading-tight">
              {formatActivityMessage(activity)}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatDistanceToNow(new Date(activity.timestamp), { addSuffix: true })}
              {activity.xpEarned > 0 && (
                <span className="ml-2 text-xs font-medium text-green-500">
                  +{activity.xpEarned} XP
                </span>
              )}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

// Component to show a summary of recent activity
export function ActivitySummary({ activities, loading, error, limit = 3 }: { activities: ActivityFeedProps['activities']; loading: boolean; error?: string | null; limit?: number }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Recent Activity</h3>
      <ActivityFeed activities={activities} loading={loading} error={error} limit={limit} className="text-sm" />
    </div>
  );
}
