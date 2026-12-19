'use client';

import { Button } from '@/components/ui/button';
import { useBadgeContext } from '@/hooks/useBadgeContext';

export function TestBadge() {
  const { awardBadge, getBadgeProgress, isBadgeUnlocked } = useBadgeContext();
  
  const handleAwardBadge = async (badgeType: string) => {
    try {
      const success = await awardBadge(badgeType as any);
      console.log(`Badge ${badgeType} awarded:`, success);
    } catch (error) {
      console.error('Error awarding badge:', error);
    }
  };

  const badges = [
    'FIRST_SIGN',
    'FIRST_COMMENT',
    'FIRST_PROPOSAL',
    'WEEKLY_STREAK',
    'COMMUNITY_BUILDER',
  ] as const;

  return (
    <div className="space-y-4 p-4">
      <h2 className="text-xl font-bold">Test Badge System</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {badges.map((badgeType) => (
          <div key={badgeType} className="border rounded-lg p-4 space-y-2">
            <h3 className="font-medium">{badgeType.replace(/_/g, ' ')}</h3>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {isBadgeUnlocked(badgeType as any) ? 'Unlocked' : 'Locked'}
              </span>
              <span className="text-sm font-mono">
                {getBadgeProgress(badgeType as any)}%
              </span>
            </div>
            <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div 
                className="h-full bg-blue-500" 
                style={{ width: `${getBadgeProgress(badgeType as any)}%` }}
              />
            </div>
            <Button 
              size="sm" 
              onClick={() => handleAwardBadge(badgeType)}
              disabled={isBadgeUnlocked(badgeType as any)}
            >
              {isBadgeUnlocked(badgeType as any) ? 'Unlocked' : 'Award Badge'}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
