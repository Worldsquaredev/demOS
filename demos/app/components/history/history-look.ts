import { BarChart3, FileText, ShieldCheck, Vote, type LucideIcon } from 'lucide-react';
import type { HistoryCategory, HistoryItem } from '../../../lib/core/history/history';

/** The same icons as the menu, in the app's bright secondary colours
 *  (owner, 2026-12-21): proposals yellow, polls green, elections violet,
 *  moderation orange. */
export const HISTORY_LOOK: Record<HistoryCategory, { icon: LucideIcon; label: string; text: string; tone: 'amber' | 'teal' | 'violet' | 'coral' }> = {
  proposals: { icon: FileText, label: 'Proposals', text: 'text-[hsl(30_90%_34%)] dark:text-[hsl(38_95%_66%)]', tone: 'amber' },
  polls: { icon: BarChart3, label: 'Polls', text: 'text-[hsl(170_80%_26%)] dark:text-[hsl(165_70%_62%)]', tone: 'teal' },
  elections: { icon: Vote, label: 'Elections', text: 'text-[hsl(262_62%_44%)] dark:text-[hsl(258_95%_80%)]', tone: 'violet' },
  moderation: { icon: ShieldCheck, label: 'Moderation', text: 'text-[hsl(14_75%_40%)] dark:text-[hsl(16_92%_70%)]', tone: 'coral' },
};

/** Where an item opens. */
export function historyHref(i: HistoryItem): string {
  if (i.kind === 'proposal') return `/proposals/${encodeURIComponent(i.id)}`;
  if (i.kind === 'poll' || i.kind === 'gpoll') return `/polls/${encodeURIComponent(i.id)}`;
  if (i.kind === 'election') return `/elections/${encodeURIComponent(i.id)}`;
  return '/moderation';
}
