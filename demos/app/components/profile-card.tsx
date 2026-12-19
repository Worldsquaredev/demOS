import Image from 'next/image';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Trophy, Award, Calendar, Flame, User, Settings, LogOut } from 'lucide-react';
import { useGamification } from '@/hooks/useGamification';
import { formatNumber, getProgressToNextLevel } from '@/lib/gamification-utils';

type ProfileCardProps = {
  user: {
    id: string;
    name: string | null;
    email: string | null;
    image: string | null;
  };
  onSignOut?: () => void;
  onEditProfile?: () => void;
};

export function ProfileCard({ user, onSignOut, onEditProfile }: ProfileCardProps) {
  const { stats, loading } = useGamification();
  
  const currentLevel = stats?.level || 1;
  const currentXp = stats?.xp || 0;
  const currentStreak = stats?.currentStreak || 0;
  const longestStreak = stats?.longestStreak || 0;
  const progress = getProgressToNextLevel(currentXp);

  return (
    <Card className="w-full overflow-hidden">
      <div className="relative h-24 bg-gradient-to-r from-blue-500 to-purple-600">
        <div className="absolute -bottom-8 left-4 h-16 w-16 overflow-hidden rounded-full border-4 border-white bg-white dark:border-gray-900">
          {user.image && user.image !== 'undefined' && user.image !== 'null' && !user.image.startsWith('ipfs://') ? (
            <Image
              src={user.image}
              alt={user.name || 'User'}
              width={64}
              height={64}
              className="h-full w-full object-cover"
              onError={() => {
                // This will handle client-side errors, but Next.js Image already has good error handling
                console.log('Image failed to load');
              }}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gray-200 text-gray-500">
              <User className="h-8 w-8" />
            </div>
          )}
        </div>
      </div>
      
      <CardHeader className="pt-10">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold">{user.name || 'Anonymous User'}</h2>
            <p className="text-sm text-muted-foreground">{user.email || 'No email provided'}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={onEditProfile}>
              <Settings className="h-4 w-4" />
              <span className="sr-only">Edit Profile</span>
            </Button>
            {onSignOut && (
              <Button variant="outline" size="icon" onClick={onSignOut}>
                <LogOut className="h-4 w-4" />
                <span className="sr-only">Sign Out</span>
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      
      <CardContent className="space-y-4">
        {/* Level and XP */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-amber-500" />
              <span className="text-sm font-medium">Level {loading ? '...' : currentLevel}</span>
            </div>
            <span className="text-sm font-medium">
              {loading ? '...' : formatNumber(currentXp)} XP
            </span>
          </div>
          <Progress value={progress} className="h-2" />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Progress to next level</span>
            <span>{progress}%</span>
          </div>
        </div>
        
        {/* Streak */}
        <div className="rounded-lg border p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-orange-500" />
              <div>
                <p className="text-sm font-medium">Current Streak</p>
                <p className="text-xs text-muted-foreground">
                  {loading ? '...' : `${currentStreak} day${currentStreak !== 1 ? 's' : ''}`}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm font-medium">Longest Streak</p>
              <p className="text-xs text-muted-foreground">
                {loading ? '...' : `${longestStreak} day${longestStreak !== 1 ? 's' : ''}`}
              </p>
            </div>
          </div>
        </div>
        
        {/* Badges */}
        <div className="rounded-lg border p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-amber-500" />
              <p className="text-sm font-medium">Badges</p>
            </div>
            <p className="text-sm text-muted-foreground">
              {loading ? '...' : `${stats?.badgesEarned || 0} earned`}
            </p>
          </div>
          
          {loading ? (
            <div className="mt-3 flex gap-2">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-10 w-10 rounded-full" />
              ))}
            </div>
          ) : stats?.recentBadges && stats.recentBadges.length > 0 ? (
            <div className="mt-3 flex gap-2">
              {stats.recentBadges.map((badge: any) => (
                <div
                  key={badge.id}
                  className="group relative h-10 w-10 overflow-hidden rounded-full border"
                  title={badge.name}
                >
                  {badge.imageUrl && badge.imageUrl !== 'undefined' && badge.imageUrl !== 'null' && !badge.imageUrl.startsWith('ipfs://') ? (
                    <Image
                      src={badge.imageUrl}
                      alt={badge.name}
                      width={40}
                      height={40}
                      className="h-full w-full object-cover"
                      onError={() => {
                        // This will handle client-side errors, but Next.js Image already has good error handling
                        console.log('Badge image failed to load');
                      }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
                      <Award className="h-5 w-5" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              No badges yet. Be active to earn some!
            </p>
          )}
        </div>
      </CardContent>
      
      <CardFooter className="border-t">
        <div className="flex w-full items-center justify-between text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <Calendar className="h-3 w-3" />
            <span>Member since</span>
          </div>
          <span>
            {new Date().toLocaleDateString('en-US', {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            })}
          </span>
        </div>
      </CardFooter>
    </Card>
  );
}
