'use client';

import { useQuery } from '@tanstack/react-query';
import type { CommunityLink, LinksChange } from '../../../lib/core/records/links';
import type { DecisionMethod } from '../../../lib/core/records/rules';

export interface CommunityProposal {
  id: string;
  title: string;
  description?: string;
  authorId?: string;
  seconds?: string[];
  ruleChange?: Record<string, unknown>;
  linksChange?: LinksChange;
  updatedAt?: string;
  createdAt?: string;
}

export interface CommunityPoll {
  id: string;
  title: string;
  description?: string;
  status?: string;
  proposalId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  createdAt?: string;
}

export interface CommunityElection {
  id: string;
  title: string;
  status?: string;
  electionType?: string;
}

export interface CommunityDetail {
  id: string;
  name: string;
  description?: string;
  createdById: string;
  memberIds: string[];
  members: Array<{ id: string; name: string | null; image: string | null }>;
  memberCount: number;
  /** 'private' hides members/results metadata from non-members; absent
      on legacy records means public (the create default). */
  visibility?: 'public' | 'private';
  /** The global community is synthesized — no record exists (ADR 040). */
  virtual?: boolean;
  /** Round three (ADR 079): set for a place group (advisory, fixed rules). */
  place?: { name: string; via: 'claim' | 'review'; notice: string } | null;
  /** 'archived': read-only; the creator may delete while alone (owner, 2026-12-21). */
  closed?: 'archived' | 'deleted' | null;
  canDelete?: boolean;
  rules?: {
    secondsRequired?: number;
    quorumPercent?: number;
    ruleChangeThresholdPercent?: number;
    votingPeriodDays?: number;
    discussionPeriodDays?: number;
    decisionEffect?: 'binding' | 'advisory';
    decisionMethod?: DecisionMethod;
  };
  /** Rulebook keys actually changed by adopted rule-change votes — drives
      the "(adopted rule)" labels on How we decide. */
  /** Exterior comms links; withheld from outsiders of a private community. */
  links?: { links: CommunityLink[]; pending: { proposalId: string; title: string }[] };
  ruleOverrides?: Record<string, number>;
  ruleHistory?: Array<{
    pollId: string;
    proposalId?: string | null;
    changes: Record<string, number>;
    appliedAt: string;
    forCount: number;
    againstCount: number;
    eligibleCount: number;
    quorumRequired: number;
    supportPercent: number;
  }>;
  proposals: CommunityProposal[];
  polls: CommunityPoll[];
  elections: CommunityElection[];
}

export interface CommunityEvent {
  id: string;
  title: string;
  start: string;
  link?: string;
}

export interface CommunityDocument {
  id: string;
  title: string;
  body?: string;
  url?: string;
  createdAt?: string;
}

// Query keys match the ones the community page has always used, so caches
// stay shared between Home and the workspace.
export function useCommunity(id?: string | null) {
  return useQuery<CommunityDetail>({
    queryKey: ['community', id],
    queryFn: async () => {
      const res = await fetch(`/api/communities/${id}`);
      if (!res.ok) throw new Error('Failed to load community');
      return res.json();
    },
    enabled: !!id,
  });
}

export function useCommunityEvents(id?: string | null) {
  return useQuery<CommunityEvent[]>({
    queryKey: ['events', id],
    queryFn: async () => {
      const res = await fetch(`/api/communities/${id}/events`);
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
    enabled: !!id,
  });
}

export function useCommunityDocuments(id?: string | null) {
  return useQuery<CommunityDocument[]>({
    queryKey: ['documents', id],
    queryFn: async () => {
      const res = await fetch(`/api/communities/${id}/documents`);
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
    enabled: !!id,
  });
}

export function useCommentCount(targetId?: string | null) {
  return useQuery<number>({
    queryKey: ['comments', targetId, 'count'],
    queryFn: async () => {
      const res = await fetch(`/api/comments?targetId=${targetId}`);
      if (!res.ok) return 0;
      const list = await res.json();
      return Array.isArray(list) ? list.length : 0;
    },
    enabled: !!targetId,
  });
}

/** Votes still accepting ballots (published, started, not ended). */
export function isVoteOpen(p: CommunityPoll, now: number = Date.now()) {
  if (p.status !== 'PUBLISHED') return false;
  if (p.endDate && new Date(p.endDate).getTime() < now) return false;
  return true;
}
