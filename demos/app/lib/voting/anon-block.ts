/**
 * M4b: the `anon` block routes attach to anonymous votes — panel/tally
 * shape plus the caller's role in the panel draw. Shared by the poll
 * detail, tally and election results routes.
 */
import { serverView } from '../records/server-view';
import { votePanel, anonTally } from '../../../lib/core/voting/anon';
import type { ReplicaView } from '../../../lib/core/records/types';

export async function anonBlock(
  kind: 'poll' | 'election', id: string, me: string | null, now: number,
  view: ReplicaView = serverView,
) {
  const panel = await votePanel(view, kind, id).catch(() => undefined);
  const tally = await anonTally(view, kind, id, now);
  const parent = await view.head(kind, id);
  const m = parent?.data?.eligibleVoterIds?.length ?? 0;
  return {
    phase: tally.phase,
    ballots: tally.ballots,
    issued: tally.issued,
    disputed: tally.disputed,
    unlocked: tally.unlocked,
    locked: tally.locked,
    t: panel?.t ?? 0,
    poolSize: panel?.pool.length ?? 0,
    shareholders: panel?.shareholders.length ?? 0,
    isPanelMember: !!me && !!panel && panel.pool.includes(me),
    isShareholder: !!me && !!panel && panel.shareholders.includes(me),
    smallElectorate: m > 0 && m < 5,
  };
}
