'use client';

import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Trophy, Award, Activity, Zap, BarChart2 } from 'lucide-react';
import { XPProgressBar } from './xp-progress-bar';
import { StreakCard } from './streak-card';
import { UserLevelBadge } from './user-level-badge';
import { BadgesList } from './badges-list';
import { ActivityFeed } from './activity-feed';
import { useProposalXP } from '@/hooks/useProposalXP';

interface StatsData {
  name: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  change: string | null;
  color: string;
}

interface UserGamificationProfileProps {
  userId?: string;
  className?: string;
  showHeader?: boolean;
  showTabs?: boolean;
  initialTab?: 'progress' | 'streak' | 'activity';
}

export function UserGamificationProfile({
  userId,
  className = '',
  showHeader = true,
  showTabs = true,
  initialTab = 'progress',
}: UserGamificationProfileProps) {
  const { xpInfo, isLoading } = useProposalXP();
  const [activeTab, setActiveTab] = React.useState(initialTab);

  if (isLoading || !xpInfo) {
    return (
      <div className={className}>
        {showHeader && (
          <div className="flex items-center justify-between mb-6">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-8 w-24" />
          </div>
        )}
        
        <div className="space-y-6">
          <div className="flex items-center gap-4">
            <Skeleton className="h-20 w-20 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          
          <div className="space-y-2">
            <Skeleton className="h-4 w-1/4" />
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-20 rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const { xp, level, currentStreak, nextMilestone, progress, nextLevelXP, levelTitle } = xpInfo;

  const statsData: StatsData[] = React.useMemo(() => [
    {
      name: 'Current Level',
      value: level,
      icon: Trophy,
      change: null,
      color: 'text-amber-500',
    },
    {
      name: 'Current Streak',
      value: `${currentStreak} ${currentStreak === 1 ? 'day' : 'days'}`,
      icon: Zap,
      change: nextMilestone?.type === 'streak' 
        ? `${Math.max(0, nextMilestone.value - currentStreak)} to next` 
        : null,
      color: 'text-rose-500',
    },
    {
      name: 'Total XP',
      value: xp.toLocaleString(),
      icon: Award,
      change: null,
      color: 'text-blue-500',
    },
    {
      name: 'Next Level',
      value: `Level ${level + 1}`,
      icon: BarChart2,
      change: nextMilestone?.type === 'level' 
        ? `${nextMilestone.xpReward} XP needed` 
        : null,
      color: 'text-emerald-500',
    }
  ], [level, currentStreak, xp, nextMilestone]);

  // Render content for the progress tab
  const renderProgressContent = () => (
    <div className="space-y-6">
      <XPProgressBar 
        level={level} 
        progress={progress} 
        nextLevelXP={nextLevelXP}
        levelTitle={levelTitle}
        currentStreak={currentStreak}
        nextMilestone={nextMilestone}
      />
      <div className="grid gap-4 md:grid-cols-2">
        {statsData.map((stat, index) => (
          <div key={index} className="p-4 border rounded-lg">
            <div className="flex items-center">
              <stat.icon className={`w-5 h-5 mr-2 ${stat.color}`} />
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  {stat.name}
                </p>
                <div className="flex items-baseline">
                  <p className="text-2xl font-bold">{stat.value}</p>
                  {stat.change && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {stat.change}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // Render the main component
  return (
    <div className={className}>
      {showHeader && (
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold">Your Progress</h2>
          <UserLevelBadge level={level} levelTitle={levelTitle} currentStreak={currentStreak} />
        </div>
      )}

      {showTabs ? (
        <Tabs 
          value={activeTab} 
          onValueChange={(value) => setActiveTab(value as 'progress' | 'streak' | 'activity')}
          className="w-full"
          defaultValue="progress"
        >
          <TabsList className="grid w-full grid-cols-3 mb-6">
            <TabsTrigger value="progress">
              <BarChart2 className="w-4 h-4 mr-2" />
              Progress
            </TabsTrigger>
            <TabsTrigger value="streak">
              <Zap className="w-4 h-4 mr-2" />
              Streak
            </TabsTrigger>
            <TabsTrigger value="activity">
              <Activity className="w-4 h-4 mr-2" />
              Activity
            </TabsTrigger>
          </TabsList>
          
          <TabsContent value="progress" className="space-y-6">
            {renderProgressContent()}
          </TabsContent>
          
          <TabsContent value="streak">
            <StreakCard />
          </TabsContent>
          
          <TabsContent value="activity" className="mt-4">
            <ActivityFeed />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="space-y-6">
          {activeTab === 'progress' && renderProgressContent()}
          {activeTab === 'streak' && <StreakCard />}
          {activeTab === 'activity' && <ActivityFeed />}
        </div>
      )}
    </div>
  );
}

// Helper function to combine class names
function cn(...classes: (string | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}

