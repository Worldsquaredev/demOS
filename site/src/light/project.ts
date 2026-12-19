/**
 * Read-side projections over the VERIFIED record set. Shows only what
 * public records support: public communities plus the virtual global
 * community, member/proposal counts, open and closed polls, and the
 * public moderation ledger. Private-community metadata that syncs
 * openly (ADR 035/D39) is never projected into the browse UI.
 */
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';
import type { ReplicaView } from '../../../demos/lib/core/records/types';
import { membersOf, activeSeconds, firstPublishedAt } from '../../../demos/lib/core/records/views';
import { logEntries } from '../../../demos/lib/core/records/logchain';
import { purgeEntries } from '../../../demos/lib/core/records/purge';
import { memoryView } from './memory-view';

export interface PollSummary {
  id: string;
  title: string;
  status: string;
  open: boolean;
  endDate?: string;
  options: { id: string; text: string }[];
  ballots: number;
  proposalId?: string;
  moderation?: boolean;
}

export interface ProposalSummary {
  id: string;
  title: string;
  status?: string;
  seconds: number;
  publishedAt?: number;
}

export interface LedgerEntry {
  cid: string;
  seq?: number;
  op?: string;
  at?: number;
}

export interface CommunityView {
  id: string;
  name: string;
  description?: string;
  virtual?: boolean;
  members: number;
  proposals: ProposalSummary[];
  openPolls: PollSummary[];
  closedPolls: PollSummary[];
  elections: { id: string; title: string; status: string }[];
  ledger: LedgerEntry[];
  reports: number;
  purges: number;
}

const POLL_OPEN = (d: any, now: number): boolean =>
  d?.status === 'PUBLISHED' && (!d.endDate || Number.isNaN(Date.parse(d.endDate)) || Date.parse(d.endDate) > now);

const pollSummary = async (view: ReplicaView, head: SignedObject<any>, now: number): Promise<PollSummary> => {
  const d = head.data;
  const ballots = (await view.heads('ballot', (b: any) => b.pollId === d.id)).length +
    (await view.heads('anon-ballot', (b: any) => b.pollId === d.id)).length;
  return {
    id: String(d.id),
    title: String(d.title ?? d.question ?? d.id),
    status: String(d.status ?? 'DRAFT'),
    open: POLL_OPEN(d, now),
    endDate: typeof d.endDate === 'string' ? d.endDate : undefined,
    options: Array.isArray(d.options) ? d.options.map((o: any) => ({ id: String(o?.id ?? ''), text: String(o?.text ?? '') })) : [],
    ballots,
    proposalId: typeof d.proposalId === 'string' ? d.proposalId : undefined,
    moderation: String(d.id).startsWith('moderation|') || undefined,
  };
};

const communityView = async (
  view: ReplicaView,
  head: SignedObject<any> | undefined,
  id: string,
  now: number,
): Promise<CommunityView> => {
  const d = head?.data ?? {};
  const members = await membersOf(view, id);
  const proposalHeads = await view.heads('proposal', (p: any) => p.communityId === id);
  const proposals: ProposalSummary[] = await Promise.all(proposalHeads.map(async (h) => ({
    id: String(h.data.id),
    title: String(h.data.title ?? h.data.id),
    status: typeof h.data.status === 'string' ? h.data.status : undefined,
    seconds: (await activeSeconds(view, h.data.id)).size,
    publishedAt: (await firstPublishedAt(view, h.data.id)) ?? undefined,
  })));
  const pollHeads = (await view.heads('poll', (p: any) =>
    p.communityId === id || (p.proposalId && proposalHeads.some((pr) => pr.data.id === p.proposalId))));
  const polls = await Promise.all(pollHeads.map((h) => pollSummary(view, h, now)));
  const elections = (await view.heads('election', (e: any) => e.communityId === id))
    .map((h) => ({
      id: String(h.data.id),
      title: String(h.data.title ?? h.data.id),
      status: String(h.data.status ?? 'DRAFT'),
    }));
  const ledger = (await logEntries(view, id)).map((e) => ({
    cid: e.cid,
    seq: typeof e.data?.seq === 'number' ? e.data.seq : undefined,
    op: typeof e.data?.op === 'string' ? e.data.op : typeof e.data?.kind === 'string' ? e.data.kind : undefined,
    at: e.timestamp,
  }));
  const reports = (await view.heads('report', (r: any) => r.communityId === id)).length;
  const purges = (await purgeEntries(view))
    .filter((p: SignedObject<any>) => p.data?.communityId === id).length;

  return {
    id,
    name: String(d.name ?? (id === 'global' ? 'Global community' : id)),
    description: typeof d.description === 'string' ? d.description : undefined,
    virtual: !head,
    members: members.size,
    proposals: proposals.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)),
    openPolls: polls.filter((p) => p.open),
    closedPolls: polls.filter((p) => !p.open),
    elections,
    ledger,
    reports,
    purges,
  };
};

export interface Projection {
  communities: CommunityView[];
  counts: { communities: number; proposals: number; openPolls: number };
}

/**
 * Project the verified record set into the browse model.
 * `visibility === 'private'` heads are excluded even though they sync
 * openly — the site browses public communities only.
 */
export async function project(records: SignedObject<any>[], now = Date.now()): Promise<Projection> {
  const view = memoryView(records);
  const communityHeads = await view.heads('community');
  const publicHeads = communityHeads.filter((h) => h.data?.visibility !== 'private');

  const communities: CommunityView[] = [];
  // The global community is virtual (defined by sigchain genesis, not a
  // record). Include it only when records actually reference it.
  const globalReferenced =
    (await view.heads('proposal', (p: any) => p.communityId === 'global')).length > 0 ||
    (await view.heads('poll', (p: any) => p.communityId === 'global')).length > 0 ||
    communityHeads.some((h) => h.data?.id === 'global');
  if (globalReferenced) {
    communities.push(await communityView(view, communityHeads.find((h) => h.data?.id === 'global'), 'global', now));
  }
  for (const head of publicHeads) {
    if (head.data?.id === 'global') continue;
    communities.push(await communityView(view, head, String(head.data.id), now));
  }

  return {
    communities,
    counts: {
      communities: communities.length,
      proposals: communities.reduce((a, c) => a + c.proposals.length, 0),
      openPolls: communities.reduce((a, c) => a + c.openPolls.length, 0),
    },
  };
}

export const findCommunity = async (
  records: SignedObject<any>[], id: string, now = Date.now(),
): Promise<CommunityView | undefined> => {
  const p = await project(records, now);
  return p.communities.find((c) => c.id === id);
};
