'use client';

import Link from 'next/link';
import { ChevronDown, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CommunityAvatar } from '@/components/ds/avatars';
import { cn } from '@/lib/utils';

/**
 * The community identity block shared by Home and the community workspace,
 * so moving between them keeps the same anchor on screen.
 */
export function CommunityHeader({
  name,
  memberCount,
  isMember,
  signedIn,
  onJoin,
  joining,
  onSwitch,
  joinable = true,
  as: Heading = 'h1',
  className,
}: {
  name: string;
  memberCount: number;
  isMember: boolean;
  signedIn: boolean;
  /** False for the virtual global community — membership is implicit,
      there is nothing to join or leave (ADR 021/040). */
  joinable?: boolean;
  onJoin?: () => void;
  joining?: boolean;
  /** When set, the name becomes a button that opens the community switcher. */
  onSwitch?: () => void;
  as?: 'h1' | 'h2';
  className?: string;
}) {
  const meta = (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <Users className="h-3.5 w-3.5" aria-hidden="true" />
        {memberCount} member{memberCount === 1 ? '' : 's'}
      </span>
      {isMember && <Badge variant="success">Member</Badge>}
    </span>
  );

  const title = (
    <Heading className="font-display text-xl font-extrabold tracking-tight text-foreground [overflow-wrap:anywhere] sm:text-2xl">
      {name}
    </Heading>
  );

  return (
    <div className={cn('flex items-center gap-3.5', className)}>
      <CommunityAvatar name={name} size="lg" />
      <div className="min-w-0 flex-1">
        {onSwitch ? (
          <button
            type="button"
            onClick={onSwitch}
            aria-haspopup="dialog"
            className="group -m-1 flex max-w-full items-center gap-1.5 rounded-xl p-1 text-left focus-ring"
          >
            {title}
            <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-y-0.5" aria-hidden="true" />
            <span className="sr-only">Switch community</span>
          </button>
        ) : (
          title
        )}
        {meta}
      </div>
      {!isMember && joinable &&
        (signedIn ? (
          <Button size="sm" shape="pill" onClick={onJoin} disabled={joining}>
            {joining ? 'Joining…' : 'Join'}
          </Button>
        ) : (
          <Button size="sm" shape="pill" variant="outline" asChild>
            <Link href="/login">Sign in to join</Link>
          </Button>
        ))}
    </div>
  );
}
