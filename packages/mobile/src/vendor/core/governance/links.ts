/**
 * A link change is an ordinary proposal carrying `linksChange`, so the
 * community decides it through the decision flow — by consent unless it
 * has chosen another method. The current list is derived from the adopted
 * changes, never stored.
 */
import type { ReplicaView } from '../records/types';
import { applyLinksChange, isLinksChange, type CommunityLink, type LinksChange } from '../records/links';
import { proposalOutcome } from './outcome';

export interface CommunityLinks {
  links: CommunityLink[];
  /** Changes still waiting for the group's decision. */
  pending: { proposalId: string; title: string }[];
}

export async function communityLinks(
  view: ReplicaView, communityId: string, now = Date.now(),
): Promise<CommunityLinks> {
  // The Global community never has exterior comms links.
  if (communityId === 'global') return { links: [], pending: [] };
  const proposals = await view.heads('proposal',
    (d) => d.communityId === communityId && d.linksChange !== undefined);
  const adopted: { at: number; id: string; change: LinksChange }[] = [];
  const pending: CommunityLinks['pending'] = [];
  for (const p of proposals) {
    if (!isLinksChange(p.data.linksChange)) continue;
    const o = await proposalOutcome(view, p.data.id, now);
    if (!o) continue;
    // A challenged decision stands until the challenge vote overturns it.
    const stands = o.state === 'adopted' || o.state === 'confirmed' ||
      o.state === 'kept-after-review' ||
      (o.state === 'challenged' && o.text.startsWith('Adopted'));
    if (stands) {
      adopted.push({ at: o.closedAt ?? 0, id: p.data.id, change: p.data.linksChange });
    } else if (p.data.status !== 'archived' &&
        (o.state === 'responding' || o.state === 'objection-vote' || o.state === 'voting')) {
      pending.push({ proposalId: p.data.id, title: p.data.title });
    }
  }
  adopted.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return { links: adopted.reduce<CommunityLink[]>((l, a) => applyLinksChange(l, a.change), []), pending };
}
