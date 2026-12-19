'use client';

import { useState, useEffect } from 'react';
import { Badge as BadgeType, BadgeTier, BADGE_TIER_WEIGHTS } from '@/lib/gamification/badge.types';
import { BadgeList } from './badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { badgeService } from '@/lib/gamification/badge.service';
import { useSession } from 'next-auth/react';

export function BadgesPage() {
  const { data: session } = useSession();
  const [badges, setBadges] = useState<BadgeType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<BadgeTier | 'all'>('all');

  useEffect(() => {
    if (!session?.user?.id) return;

    const loadBadges = async () => {
      try {
        setIsLoading(true);
        const userBadges = await badgeService.getUserBadges(session.user.id);
        setBadges(userBadges);
      } catch (error) {
        console.error('Error loading badges:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadBadges();
  }, [session?.user?.id]);

  const filteredBadges = activeTab === 'all' 
    ? badges 
    : badges.filter(badge => badge.tier === activeTab);

  const earnedBadges = badges.filter(badge => badge.unlockedAt);
  const totalBadges = badges.length;
  const completionPercentage = totalBadges > 0 
    ? Math.round((earnedBadges.length / totalBadges) * 100) 
    : 0;

  const tierCounts = badges.reduce((acc, badge) => {
    acc[badge.tier] = (acc[badge.tier] || 0) + 1;
    return acc;
  }, {} as Record<BadgeTier, number>);

  const earnedTierCounts = badges.reduce((acc, badge) => {
    if (badge.unlockedAt) {
      acc[badge.tier] = (acc[badge.tier] || 0) + 1;
    }
    return acc;
  }, {} as Record<BadgeTier, number>);

  if (isLoading) {
    return (
      <div className="container mx-auto p-4">
        <Skeleton className="h-10 w-64 mb-6" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="space-y-4">
              <Skeleton className="h-6 w-48" />
              <div className="grid grid-cols-3 gap-4">
                <Skeleton className="h-32 rounded-lg" />
                <Skeleton className="h-32 rounded-lg" />
                <Skeleton className="h-32 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Your Badges</h1>
        <p className="text-muted-foreground">
          Earn badges by participating in the demOS community
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard 
          title="Total Badges" 
          value={`${earnedBadges.length} / ${totalBadges}`} 
          description={`${completionPercentage}% collected`}
          progress={completionPercentage / 100}
        />
        
        <StatCard 
          title="Bronze Badges" 
          value={`${earnedTierCounts.BRONZE || 0} / ${tierCounts.BRONZE || 0}`}
          description="Beginner achievements"
          progress={tierCounts.BRONZE ? (earnedTierCounts.BRONZE || 0) / tierCounts.BRONZE : 0}
        />
        
        <StatCard 
          title="Silver Badges" 
          value={`${earnedTierCounts.SILVER || 0} / ${tierCounts.SILVER || 0}`}
          description="Intermediate achievements"
          progress={tierCounts.SILVER ? (earnedTierCounts.SILVER || 0) / tierCounts.SILVER : 0}
        />
        
        <StatCard 
          title="Gold & Platinum" 
          value={`${(earnedTierCounts.GOLD || 0) + (earnedTierCounts.PLATINUM || 0)} / ${(tierCounts.GOLD || 0) + (tierCounts.PLATINUM || 0)}`}
          description="Elite achievements"
          progress={((earnedTierCounts.GOLD || 0) + (earnedTierCounts.PLATINUM || 0)) / 
                   ((tierCounts.GOLD || 0) + (tierCounts.PLATINUM || 0) || 1)}
        />
      </div>

      <Tabs defaultValue="all" onValueChange={(value) => setActiveTab(value as BadgeTier | 'all')}>
        <div className="flex items-center justify-between mb-6">
          <TabsList>
            <TabsTrigger value="all">All Badges</TabsTrigger>
            <TabsTrigger value="PLATINUM">Platinum</TabsTrigger>
            <TabsTrigger value="GOLD">Gold</TabsTrigger>
            <TabsTrigger value="SILVER">Silver</TabsTrigger>
            <TabsTrigger value="BRONZE">Bronze</TabsTrigger>
          </TabsList>
          
          <div className="text-sm text-muted-foreground">
            {filteredBadges.length} {filteredBadges.length === 1 ? 'badge' : 'badges'}
          </div>
        </div>

        <TabsContent value={activeTab}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {filteredBadges.map((badge) => (
              <BadgeCard key={badge.id} badge={badge} />
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function BadgeCard({ badge }: { badge: BadgeType }) {
  return (
    <div className="relative group">
      <div className={cn(
        'p-1 rounded-lg transition-all duration-200',
        badge.unlockedAt 
          ? 'bg-gradient-to-br from-yellow-400 to-amber-500 shadow-lg'
          : 'bg-muted/50 border border-muted-foreground/10',
        'group-hover:shadow-md group-hover:-translate-y-1',
        'h-full flex flex-col'
      )}>
        <div className={cn(
          'bg-background rounded-lg p-4 flex flex-col items-center text-center h-full',
          !badge.unlockedAt ? 'opacity-80' : undefined
        )}>
          <div className="relative mb-4">
            <div className={cn(
              'w-16 h-16 rounded-full flex items-center justify-center text-3xl',
              badge.unlockedAt 
                ? 'bg-gradient-to-br from-yellow-100 to-amber-100 text-amber-600'
                : 'bg-muted text-muted-foreground/30',
              'mb-2'
            )}>
              {badge.icon}
            </div>
            {!badge.unlockedAt && (
              <div className="absolute -top-1 -right-1 bg-background rounded-full p-1 shadow">
                <div className="w-5 h-5 bg-muted rounded-full flex items-center justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </div>
              </div>
            )}
          </div>
          
          <h3 className="font-semibold text-lg mb-1">{badge.title}</h3>
          <p className="text-sm text-muted-foreground mb-3">{badge.description}</p>
          
          <div className="mt-auto w-full">
            {badge.unlockedAt ? (
              <div className="text-xs text-green-600 font-medium">
                Unlocked on {new Date(badge.unlockedAt).toLocaleDateString()}
              </div>
            ) : (
              <div className="w-full bg-muted rounded-full h-2 mb-2">
                <div 
                  className="bg-primary h-2 rounded-full transition-all duration-500"
                  style={{ width: `${badge.progress || 0}%` }}
                />
              </div>
            )}
            
            <div className="flex justify-between items-center text-xs text-muted-foreground">
              <span>{badge.unlockedAt ? 'Earned' : `${badge.progress}% complete`}</span>
              <span className="font-medium">+{badge.xpReward} XP</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ 
  title, 
  value, 
  description, 
  progress 
}: { 
  title: string; 
  value: string; 
  description: string; 
  progress: number;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <CardDescription className="text-2xl font-bold text-foreground">
          {value}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="text-xs text-muted-foreground mb-2">{description}</div>
        <div className="w-full bg-muted rounded-full h-2">
          <div 
            className="bg-primary h-2 rounded-full transition-all duration-500"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function cn(...classes: (string | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}
