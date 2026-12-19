'use client';

import React from 'react';
import { 
  ResponsiveLayout, 
  AdaptiveCard, 
  AdaptiveGrid, 
  GridItem,
  Swipeable 
} from './index';
import { useMobileDetection } from '@/hooks/useMobileDetection';
import { Button } from '@/components/ui/button';
import { Award, ChevronRight, Star, ThumbsUp, Trophy } from 'lucide-react';

/**
 * Sample mobile page that demonstrates the Mobile UI Foundation components
 * Showcases responsive layout, touch interactions, and gamification elements
 */
export function SampleMobilePage() {
  const { isMobileView } = useMobileDetection();
  const [activeTab, setActiveTab] = React.useState('achievements');
  
  // Sample data for demonstration
  const achievements = [
    { 
      id: 1, 
      title: 'First Vote', 
      description: 'Cast your first vote in a poll', 
      completed: true, 
      points: 10,
      icon: <ThumbsUp className="h-8 w-8 text-primary" />
    },
    { 
      id: 2, 
      title: 'Proposal Creator', 
      description: 'Create your first proposal', 
      completed: true, 
      points: 25,
      icon: <Star className="h-8 w-8 text-amber-500" />
    },
    { 
      id: 3, 
      title: 'Community Leader', 
      description: 'Have 5 of your proposals approved', 
      completed: false, 
      points: 100,
      icon: <Trophy className="h-8 w-8 text-indigo-500" />
    },
  ];
  
  const handleSwipe = (direction: string) => {
    if (direction === 'left') {
      setActiveTab('leaderboard');
    } else if (direction === 'right') {
      setActiveTab('achievements');
    }
  };
  
  // Sample header with tabs
  const header = (
    <div className="container mx-auto px-4 py-2 flex items-center justify-between">
      <h1 className="text-xl font-bold">demOS</h1>
      
      <div className="flex space-x-2">
        <Button
          variant={activeTab === 'achievements' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('achievements')}
        >
          Achievements
        </Button>
        <Button
          variant={activeTab === 'leaderboard' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('leaderboard')}
        >
          Leaderboard
        </Button>
      </div>
    </div>
  );
  
  // Sample footer
  const footer = (
    <div className="text-center text-sm text-muted-foreground">
      © {new Date().getFullYear()} demOS - A Decentralized Civic Engagement Platform
    </div>
  );
  
  // Sample navigation items with badges
  const navigationItems = [
    { name: 'Home', href: '/', icon: <Award className="h-6 w-6" /> },
    { name: 'Achievements', href: '/achievements', icon: <Trophy className="h-6 w-6" />, badge: 2 },
    { name: 'Profile', href: '/profile', icon: <Award className="h-6 w-6" /> },
  ];

  return (
    <ResponsiveLayout
      header={header}
      footer={footer}
      navigationItems={navigationItems}
    >
      <Swipeable
        onSwipeLeft={() => handleSwipe('left')}
        onSwipeRight={() => handleSwipe('right')}
      >
        {activeTab === 'achievements' ? (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold">Your Achievements</h2>
            <p className="text-muted-foreground">
              Complete activities to earn points and unlock badges
            </p>
            
            <AdaptiveGrid
              columns={{
                mobile: 1,
                tablet: 2,
                desktop: 3
              }}
              gap={{
                mobile: 4,
                tablet: 6,
                desktop: 6
              }}
            >
              {achievements.map((achievement) => (
                <GridItem key={achievement.id}>
                  <AdaptiveCard
                    title={achievement.title}
                    subtitle={`${achievement.points} XP`}
                    badge={achievement.completed ? '✓' : undefined}
                    badgeColor={achievement.completed ? 'bg-green-500' : ''}
                    footer={
                      <div className="flex justify-between w-full">
                        <span className="text-sm text-muted-foreground">
                          {achievement.completed ? 'Completed' : 'In Progress'}
                        </span>
                        <ChevronRight className="h-5 w-5 text-muted-foreground" />
                      </div>
                    }
                  >
                    <div className="flex items-center gap-4">
                      <div className="rounded-full bg-muted p-2">
                        {achievement.icon}
                      </div>
                      <p>{achievement.description}</p>
                    </div>
                  </AdaptiveCard>
                </GridItem>
              ))}
            </AdaptiveGrid>
            
            <div className="mt-8 text-center">
              <p className="text-sm text-muted-foreground">
                {isMobileView ? 'Swipe left' : 'Click the Leaderboard tab'} to see the leaderboard
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold">Leaderboard</h2>
            <p className="text-muted-foreground">
              Top contributors in your community
            </p>
            
            <AdaptiveGrid columns={{ mobile: 1 }}>
              {[1, 2, 3].map((position) => (
                <GridItem key={position}>
                  <AdaptiveCard
                    title={`User ${position}`}
                    subtitle={`${500 - position * 75} XP`}
                    badge={position}
                    badgeColor={
                      position === 1 
                        ? 'bg-yellow-500' 
                        : position === 2 
                          ? 'bg-gray-400' 
                          : 'bg-amber-700'
                    }
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center">
                          <span className="font-bold">{position}</span>
                        </div>
                        <div>
                          <p>Completed {10 - position} proposals</p>
                          <p className="text-xs text-muted-foreground">Active since Jan 2025</p>
                        </div>
                      </div>
                      <Trophy className={`h-6 w-6 ${
                        position === 1 
                          ? 'text-yellow-500' 
                          : position === 2 
                            ? 'text-gray-400' 
                            : 'text-amber-700'
                      }`} />
                    </div>
                  </AdaptiveCard>
                </GridItem>
              ))}
            </AdaptiveGrid>
            
            <div className="mt-8 text-center">
              <p className="text-sm text-muted-foreground">
                {isMobileView ? 'Swipe right' : 'Click the Achievements tab'} to see your achievements
              </p>
            </div>
          </div>
        )}
      </Swipeable>
    </ResponsiveLayout>
  );
}

export default SampleMobilePage;
