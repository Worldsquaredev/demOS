import React from 'react';
import { Trophy, Award, Star, Zap, Check, MessageSquare, FileText, User, Share2, Users } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import Image from 'next/image';

const badgeIcons: Record<string, React.ReactNode> = {
  'First Proposal': <FileText className="h-5 w-5" />,
  'Proposal Signer': <Check className="h-5 w-5" />,
  'Commentator': <MessageSquare className="h-5 w-5" />,
  'Community Builder': <Users className="h-5 w-5" />,
  'Sharing is Caring': <Share2 className="h-5 w-5" />,
  'Profile Completer': <User className="h-5 w-5" />,
  '7-Day Streak': <Zap className="h-5 w-5" />,
  '30-Day Streak': <Zap className="h-5 w-5" />,
  '90-Day Streak': <Zap className="h-5 w-5" />,
  '180-Day Streak': <Zap className="h-5 w-5" />,
  '1-Year Streak': <Zap className="h-5 w-5" />,
  'Level 5': <Award className="h-5 w-5" />,
  'Level 10': <Award className="h-5 w-5" />,
  'Level 20': <Award className="h-5 w-5" />,
  'Level 30': <Award className="h-5 w-5" />,
  'Level 40': <Award className="h-5 w-5" />,
  'Level 50': <Trophy className="h-5 w-5" />,
};

const badgeColors: Record<string, string> = {
  'First Proposal': 'bg-blue-50 text-blue-600',
  'Proposal Signer': 'bg-green-50 text-green-600',
  'Commentator': 'bg-purple-50 text-purple-600',
  'Community Builder': 'bg-amber-50 text-amber-600',
  'Sharing is Caring': 'bg-indigo-50 text-indigo-600',
  'Profile Completer': 'bg-teal-50 text-teal-600',
  '7-Day Streak': 'bg-rose-50 text-rose-600',
  '30-Day Streak': 'bg-rose-50 text-rose-600',
  '90-Day Streak': 'bg-rose-50 text-rose-600',
  '180-Day Streak': 'bg-rose-50 text-rose-600',
  '1-Year Streak': 'bg-rose-50 text-rose-600',
  'Level 5': 'bg-amber-50 text-amber-600',
  'Level 10': 'bg-slate-50 text-slate-600',
  'Level 20': 'bg-yellow-50 text-yellow-600',
  'Level 30': 'bg-blue-50 text-blue-600',
  'Level 40': 'bg-purple-50 text-purple-600',
  'Level 50': 'bg-gradient-to-br from-purple-100 to-pink-100 text-purple-800',
};

interface Badge {
  id: string;
  name: string;
  description: string;
  image?: string;
  earnedAt: Date;
  isPinned: boolean;
}

interface BadgesListProps {
  badges: Badge[];
  loading?: boolean;
  className?: string;
  maxBadges?: number;
  showTitle?: boolean;
  showAllLink?: boolean;
}

export function BadgesList({
  badges = [],
  loading = false,
  className = '',
  maxBadges = 6,
  showTitle = true,
  showAllLink = true,
}: BadgesListProps) {
  if (loading) {
    return (
      <div className={className}>
        {showTitle && <h3 className="text-sm font-medium mb-3">Badges</h3>}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
          {[...Array(maxBadges)].map((_, i) => (
            <div key={i} className="flex flex-col items-center">
              <Skeleton className="h-12 w-12 rounded-full mb-1.5" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (badges.length === 0) {
    return (
      <div className={cn('text-center py-6', className)}>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-3">
          <Award className="h-6 w-6 text-muted-foreground" />
        </div>
        <h3 className="text-sm font-medium text-foreground">No badges yet</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Complete actions to earn badges
        </p>
      </div>
    );
  }

  const displayedBadges = maxBadges ? badges.slice(0, maxBadges) : badges;

  return (
    <div className={className}>
      {showTitle && (
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-medium">Badges</h3>
          {showAllLink && badges.length > maxBadges && (
            <button className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              View all ({badges.length})
            </button>
          )}
        </div>
      )}
      
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {displayedBadges.map((badge) => (
          <TooltipProvider key={badge.id}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex flex-col items-center group cursor-pointer">
                  <div
                    className={cn(
                      'h-12 w-12 rounded-full flex items-center justify-center mb-1.5',
                      'transition-transform group-hover:scale-110',
                      badgeColors[badge.name] || 'bg-muted text-muted-foreground',
                      badge.isPinned ? 'ring-2 ring-offset-2 ring-primary/50' : undefined
                    )}
                  >
                    {badge.image && badge.image !== 'undefined' && badge.image !== 'null' && !badge.image.startsWith('ipfs://') ? (
                      <Image
                        src={badge.image}
                        alt={badge.name}
                        width={48}
                        height={48}
                        className="h-full w-full object-contain p-1.5"
                        onError={() => {
                          console.log('Badge image failed to load in BadgesList');
                        }}
                      />
                    ) : (
                      badgeIcons[badge.name] || <Award className="h-5 w-5" />
                    )}
                  </div>
                  <span className="text-xs text-center font-medium text-foreground line-clamp-1">
                    {badge.name}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent className="max-w-[200px] text-center">
                <p className="font-medium">{badge.name}</p>
                <p className="text-xs text-muted-foreground">{badge.description}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Earned {new Date(badge.earnedAt).toLocaleDateString()}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ))}
        
        {badges.length > maxBadges && showAllLink && (
          <div className="flex flex-col items-center justify-center">
            <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center mb-1.5">
              <span className="text-muted-foreground text-xl font-bold">+{badges.length - maxBadges}</span>
            </div>
            <span className="text-xs text-muted-foreground">More</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Helper function to get a badge by name
export function getBadgeByName(name: string, badges: Badge[]): Badge | undefined {
  return badges.find(badge => badge.name === name);
}

// Helper function to check if a badge is earned
function cn(...classes: (string | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}
