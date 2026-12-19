'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BarChart3, CalendarDays, FileText, Users, Vote } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ChipTone } from '@/components/ds/icon-chip';
import { getCurrentCommunity } from '@/lib/ui/local-prefs';
import { communityIdFromPath } from './nav-config';

export interface CreateOption {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  tone: ChipTone;
}

/**
 * What a member can start, scoped to the community they are in (the route
 * they're on, else the community chosen on Home). Every entry opens an
 * existing creation flow.
 */
export function useCreateOptions(): { options: CreateOption[]; communityId: string | null } {
  const pathname = usePathname();
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => setSaved(getCurrentCommunity()), [pathname]);
  const communityId = communityIdFromPath(pathname) ?? saved;
  const q = communityId ? `?communityId=${encodeURIComponent(communityId)}` : '';

  const options: CreateOption[] = [
    {
      href: `/proposals/new${q}`,
      label: 'Proposal',
      hint: 'Put an idea in front of your group',
      icon: FileText,
      tone: 'teal',
    },
    {
      href: `/polls/create${q}`,
      label: 'Poll',
      hint: 'Ask a quick question anyone can answer',
      icon: BarChart3,
      tone: 'violet',
    },
  ];
  if (communityId) {
    options.push(
      {
        href: `/communities/${encodeURIComponent(communityId)}?tab=meetings`,
        label: 'Meeting',
        hint: 'Schedule a time to meet, with a link',
        icon: CalendarDays,
        tone: 'amber',
      },
      {
        href: `/communities/${encodeURIComponent(communityId)}?tab=elections&new=election`,
        label: 'Election',
        hint: 'Early version · results are not independently verified',
        icon: Vote,
        tone: 'blue',
      }
    );
  }
  options.push({
    href: '/communities?new=1',
    label: 'Community',
    hint: 'A home for your group’s proposals and decisions',
    icon: Users,
    tone: 'coral',
  });
  return { options, communityId };
}
