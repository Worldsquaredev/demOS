'use client';

import React from 'react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { ActiveUser } from '@/lib/proposals/real-time-collaboration.service';
import { formatDistanceToNow } from 'date-fns';

interface PresenceIndicatorProps {
  activeUsers: ActiveUser[];
  maxVisible?: number;
  showStatus?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function PresenceIndicator({
  activeUsers,
  maxVisible = 3,
  showStatus = true,
  size = 'md',
  className = '',
}: PresenceIndicatorProps) {
  if (!activeUsers || activeUsers.length === 0) {
    return null;
  }

  // Sort users by status (online first, then idle, then away)
  const sortedUsers = [...activeUsers].sort((a, b) => {
    const statusOrder = { online: 0, idle: 1, away: 2 };
    return statusOrder[a.status] - statusOrder[b.status];
  });

  const visibleUsers = sortedUsers.slice(0, maxVisible);
  const remainingCount = sortedUsers.length - maxVisible;

  // Determine avatar size based on the size prop
  const avatarSize = {
    sm: 'h-6 w-6',
    md: 'h-8 w-8',
    lg: 'h-10 w-10',
  }[size];

  // Determine status indicator size based on the size prop
  const statusSize = {
    sm: 'h-2 w-2',
    md: 'h-2.5 w-2.5',
    lg: 'h-3 w-3',
  }[size];

  // Determine status indicator position based on the size prop
  const statusPosition = {
    sm: '-bottom-0.5 -right-0.5',
    md: '-bottom-0.5 -right-0.5',
    lg: '-bottom-1 -right-1',
  }[size];

  return (
    <div className={`flex items-center ${className}`}>
      <div className="flex -space-x-2">
        {visibleUsers.map((user) => (
          <TooltipProvider key={user.id} delayDuration={300}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="relative">
                  <Avatar className={`${avatarSize} border-2 border-background`}>
                    <AvatarImage src={user.image || undefined} alt={user.name || 'User'} />
                    <AvatarFallback>
                      {user.name
                        ? user.name
                            .split(' ')
                            .map((n) => n[0])
                            .join('')
                            .toUpperCase()
                            .substring(0, 2)
                        : 'U'}
                    </AvatarFallback>
                  </Avatar>
                  {showStatus && (
                    <span
                      className={`absolute ${statusPosition} block ${statusSize} rounded-full ring-2 ring-background ${
                        user.status === 'online'
                          ? 'bg-green-500'
                          : user.status === 'idle'
                          ? 'bg-amber-500'
                          : 'bg-gray-400'
                      }`}
                    />
                  )}
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                <div className="flex flex-col gap-1">
                  <div className="font-medium">{user.name || 'Anonymous User'}</div>
                  <div className="text-muted-foreground text-xs flex items-center gap-1.5">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        user.status === 'online'
                          ? 'bg-green-500'
                          : user.status === 'idle'
                          ? 'bg-amber-500'
                          : 'bg-gray-400'
                      }`}
                    />
                    <span>
                      {user.status === 'online'
                        ? 'Online'
                        : user.status === 'idle'
                        ? 'Idle'
                        : 'Away'}
                    </span>
                  </div>
                  {user.focusedSectionId && (
                    <div className="text-muted-foreground text-xs">
                      Editing section {user.focusedSectionId.split('-')[0]}
                    </div>
                  )}
                  <div className="text-muted-foreground text-xs">
                    Active {formatDistanceToNow(new Date(user.lastActive), { addSuffix: true })}
                  </div>
                </div>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ))}
      </div>

      {remainingCount > 0 && (
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="secondary"
                className={`ml-1 ${
                  size === 'sm' ? 'text-xs' : size === 'md' ? 'text-sm' : 'text-base'
                }`}
              >
                +{remainingCount}
              </Badge>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              <div className="flex flex-col gap-1">
                <div className="font-medium">Other collaborators</div>
                {sortedUsers.slice(maxVisible).map((user) => (
                  <div key={user.id} className="flex items-center gap-1.5">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        user.status === 'online'
                          ? 'bg-green-500'
                          : user.status === 'idle'
                          ? 'bg-amber-500'
                          : 'bg-gray-400'
                      }`}
                    />
                    <span>{user.name || 'Anonymous User'}</span>
                  </div>
                ))}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </div>
  );
}

export function SectionPresenceIndicator({
  activeUsers,
  sectionId,
  maxVisible = 3,
  size = 'sm',
  className = '',
}: {
  activeUsers: ActiveUser[];
  sectionId: string;
  maxVisible?: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  // Filter users who are focused on this section
  const usersInSection = activeUsers.filter(
    (user) => user.focusedSectionId === sectionId && user.status !== 'away'
  );

  if (usersInSection.length === 0) {
    return null;
  }

  return (
    <PresenceIndicator
      activeUsers={usersInSection}
      maxVisible={maxVisible}
      showStatus={true}
      size={size}
      className={className}
    />
  );
}

export function CursorIndicator({
  userId,
  userName,
  color = 'blue',
}: {
  userId: string;
  userName: string | null;
  color?: string;
}) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            className={`absolute h-5 w-0.5 bg-${color}-500 cursor-pointer`}
            style={{ backgroundColor: color }}
          />
        </TooltipTrigger>
        <TooltipContent side="right" className="text-xs py-1 px-2">
          {userName || 'Anonymous User'}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
