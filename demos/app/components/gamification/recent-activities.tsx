import { Activity, Clock, Zap, TrendingUp, Award } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useActivities } from '@/hooks/useGamification';
import { formatDistanceToNow } from 'date-fns';
import { getActivityIcon } from '@/lib/gamification-utils';

type RecentActivitiesProps = {
  limit?: number;
  className?: string;
};

export function RecentActivities({ limit = 5, className }: RecentActivitiesProps) {
  const { activities: allActivities, loading } = useActivities();
  const activities = allActivities?.slice(0, limit);
  
  if (loading) {
    return (
      <div className={className}>
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Activity className="h-4 w-4" />
          <span>Recent Activity</span>
        </div>
        <div className="mt-3 space-y-3">
          {[...Array(limit)].map((_, i) => (
            <div key={i} className="flex items-start gap-3">
              <Skeleton className="mt-0.5 h-4 w-4 rounded-full" />
              <div className="flex-1 space-y-1">
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-2.5 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }
  
  if (!activities || activities.length === 0) {
    return (
      <div className={className}>
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Activity className="h-4 w-4" />
          <span>Recent Activity</span>
        </div>
        <div className="mt-4 rounded-lg border border-dashed p-6 text-center">
          <Zap className="mx-auto h-6 w-6 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">No recent activity</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Your activities will appear here
          </p>
        </div>
      </div>
    );
  }
  
  return (
    <div className={className}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Activity className="h-4 w-4" />
          <span>Recent Activity</span>
        </div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="h-3 w-3" />
          <span>Time</span>
        </div>
      </div>
      
      <div className="mt-3 space-y-3">
        {activities.map((activity) => (
          <div key={activity.id} className="group flex items-start gap-3">
            <div className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-muted text-sm">
              {getActivityIcon(activity.activityType ?? activity.type)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="line-clamp-1 text-sm">
                {activity.description || 'Completed an activity'}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5">
                {activity.xpEarned > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-300">
                    <TrendingUp className="h-2.5 w-2.5" />
                    +{activity.xpEarned} XP
                  </span>
                )}
                {activity.badge && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                    <Award className="h-2.5 w-2.5" />
                    {activity.badge.name}
                  </span>
                )}
              </div>
            </div>
            <div className="flex-shrink-0 text-xs text-muted-foreground">
              {formatDistanceToNow(new Date(activity.createdAt), { addSuffix: true })}
            </div>
          </div>
        ))}
      </div>
      
      {activities.length >= limit && (
        <div className="mt-3 text-center">
          <button className="text-xs font-medium text-primary hover:underline">
            View all activity
          </button>
        </div>
      )}
    </div>
  );
}
