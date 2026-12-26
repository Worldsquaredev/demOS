/**
 * Derived views over a ReplicaView — pure functions shared by the
 * validators and (later) app/mobile reads.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from './types';
import { resolveHead } from './heads';
import { resolveCommunityRules, linksDecisionRules, evaluateBinaryDecision, placeClaim, PLACE_RULES, PLACE_ADJUSTABLE, ruleChangeThreshold } from './rules';
import { checkRulebook } from './guardrails';
import type { CommunityRulebook, ResolvedCommunityRules } from './rules';
import { logEntries, dropUnloggedRetractions, loggedRecordCids, dropUnloggedWith } from './logchain';
export { dropUnloggedRetractions };

export function historicalView(view: ReplicaView, at: number): ReplicaView {
  const versions = async (type: string, id: string) => (await view.versions(type, id)).filter(r => (r.timestamp ?? 0) <= at);
  const head = async (type: string, id: string) => resolveHead(await versions(type, id)).head;
  return {
    versions, head,
    async getByCid(cid) {
      const record = await view.getByCid(cid);
      return record && (record.timestamp ?? 0) <= at ? record : undefined;
    },
    async heads(type, filter) {
      // T-018: one pass over every version of the type when the view can
      // give them all at once. The per-id path below made one async
      // versions() call per record id, per call — millions on a busy phone.
      if (view.versionsByType) {
        const out: SignedObject<any>[] = [];
        for (const vs of (await view.versionsByType(type)).values()) {
          const h = resolveHead(vs.filter(r => (r.timestamp ?? 0) <= at)).head;
          if (h && (!filter || filter(h.data))) out.push(h);
        }
        return out;
      }
      const ids = [...new Set((await view.heads(type)).map(r => r.data.id))];
      const records = await Promise.all(ids.map(id => head(type, id)));
      return records.filter((r): r is SignedObject<any> => !!r && (!filter || filter(r.data)));
    },
    sigchain: id => view.sigchain(id),
    byAuthor: view.byAuthor ? async (id, since) => (await view.byAuthor!(id, since)).filter(r => (r.timestamp ?? 0) <= at) : undefined,
    versionsByType: view.versionsByType ? async (type) => {
      const out = new Map<string, SignedObject<any>[]>();
      for (const [id, vs] of await view.versionsByType!(type)) {
        const kept = vs.filter(r => (r.timestamp ?? 0) <= at);
        if (kept.length) out.set(id, kept);
      }
      return out;
    } : undefined,
  };
}

/** All versions of the entry for (parentId|accountId) of a type. */
export async function entryVersions(
  view: ReplicaView, type: string, parentId: string, accountId: string,
): Promise<SignedObject<any>[]> {
  return view.versions(type, `${parentId}|${accountId}`);
}

/** Head of the per-account entry, considering only versions with
 *  envelope timestamp <= at when given. */
export async function entryHead(
  view: ReplicaView, type: string, parentId: string, accountId: string, at?: number,
): Promise<SignedObject<any> | undefined> {
  let versions = await view.versions(type, `${parentId}|${accountId}`);
  if (at !== undefined) versions = versions.filter((v) => (v.timestamp ?? 0) <= at);
  return resolveHead(versions).head;
}

/** Joined members of a community at a timestamp, with join times. */
export async function membersOf(
  view: ReplicaView, communityId: string, at?: number,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  // T-018: every removal in one read, not one head() per member.
  const removals = new Map<string, number>();
  // Keyed by the record id, exactly as the old per-member lookup was.
  for (const r of await view.heads('account-removal')) {
    const id = r.data?.id;
    if (typeof id === 'string' && id.startsWith('account-removal|')) {
      removals.set(id.slice('account-removal|'.length), r.timestamp ?? 0);
    }
  }
  const removedBy = (accountId: string) => {
    const t = removals.get(accountId);
    return t !== undefined && (at === undefined || t <= at);
  };
  if (communityId === 'global') {
    // Accounts exist independently of explicit community membership. Use genesis
    // timestamps so historical electorates do not include accounts born later.
    const links = await view.heads('sigchain-link', (d) => d.op === 'genesis');
    for (const link of links) {
      if (at !== undefined && (link.timestamp ?? 0) > at) continue;
      if (removedBy(link.data.accountId)) continue;
      out.set(link.data.accountId, link.timestamp ?? 0);
    }
    return out;
  }
  const all = await view.heads('membership', (d) => d.communityId === communityId);
  const logged = all.length ? await loggedRecordCids(view, communityId) : null;
  for (const h of all) {
    const accountId = h.data.accountId as string;
    if (removedBy(accountId)) continue;
    const versions = await view.versions('membership', `${communityId}|${accountId}`);
    let filtered = at !== undefined ? versions.filter((v) => (v.timestamp ?? 0) <= at) : versions;
    filtered = dropUnloggedWith(logged, filtered);
    const head = resolveHead(filtered).head;
    if (head?.data.status === 'joined') {
      const joined = filtered
        .filter((v) => v.data.status === 'joined')
        .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0))[0];
      out.set(accountId, joined?.timestamp ?? head.timestamp ?? 0);
    }
  }
  return out;
}

export async function isMember(
  view: ReplicaView, communityId: string, accountId: string, at?: number,
): Promise<boolean> {
  if (communityId === 'global') return (await membersOf(view, communityId, at)).has(accountId);
  // T-018: the same rule as membersOf for one account, without deriving
  // every member (validators call this for nearly every record).
  const removal = await view.head('account-removal', `account-removal|${accountId}`);
  if (removal && (at === undefined || (removal.timestamp ?? 0) <= at)) return false;
  const versions = await view.versions('membership', `${communityId}|${accountId}`);
  if (!versions.length) return false;
  let filtered = at !== undefined ? versions.filter((v) => (v.timestamp ?? 0) <= at) : versions;
  filtered = await dropUnloggedRetractions(view, communityId, filtered);
  return resolveHead(filtered).head?.data.status === 'joined';
}

/** proposal role: owner, or the role on an accepted collaboration. */
export async function roleOf(
  view: ReplicaView, proposalId: string, accountId: string,
): Promise<'owner' | 'admin' | 'editor' | 'viewer' | null> {
  const proposal = await view.head('proposal', proposalId);
  if (!proposal) return null;
  if (proposal.data.ownerId === accountId || proposal.data.authorId === accountId) return 'owner';
  const collab = await entryHead(view, 'collaboration', proposalId, accountId);
  if (collab?.data.status === 'accepted') {
    const role = collab.data.role;
    if (role === 'admin' || role === 'editor' || role === 'viewer') return role;
  }
  return null;
}

/** Currently-active seconds for a proposal. */
export async function activeSeconds(
  view: ReplicaView, proposalId: string, at?: number,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const all = await view.heads('second', (d) => d.proposalId === proposalId);
  for (const h of all) {
    const accountId = h.data.authorId as string;
    const versions = await view.versions('second', `${proposalId}|${accountId}`);
    const filtered = at !== undefined ? versions.filter((v) => (v.timestamp ?? 0) <= at) : versions;
    const head = resolveHead(filtered).head;
    if (head?.data.active === true) out.set(accountId, head.timestamp ?? 0);
  }
  return out;
}

/** Effective status of a proposal version: 0.1.5 Windows records carry no
 *  status field at all and are treated as published at creation. */
export function proposalStatus(data: { status?: unknown }): string {
  return typeof data?.status === 'string' ? data.status : 'published';
}

/** Canonical election terms are a list of strings (the phone's shape);
 *  0.1.5 Windows records carry {id, content, version} objects — read
 *  either through this normalizer. */
export function electionTerms(terms: unknown): string[] {
  if (!Array.isArray(terms)) return [];
  const out: string[] = [];
  for (const t of terms) {
    if (typeof t === 'string') out.push(t);
    else if (t && typeof t === 'object' &&
        typeof (t as { content?: unknown }).content === 'string') {
      out.push((t as { content: string }).content);
    }
  }
  return out;
}

/** Display name from the account's own `profile` record — never invented. */
export async function profileName(
  view: ReplicaView, accountId?: string | null,
): Promise<string | null> {
  if (!accountId) return null;
  const p = await view.head('profile', accountId).catch(() => undefined);
  const name = p?.data?.name;
  return typeof name === 'string' && name.trim() ? name : null;
}

/** A candidate's display name: the account's profile name, else the
 *  typed name on older nominations, else the account id itself. */
export async function candidateName(
  view: ReplicaView, accountId: string | null | undefined, storedName?: unknown,
): Promise<string | null> {
  if (!accountId) return null;
  return (await profileName(view, accountId))
    ?? (typeof storedName === 'string' && storedName.trim() ? storedName : null)
    ?? accountId;
}

/** Envelope timestamp of the proposal's first 'published' status version. */
export async function firstPublishedAt(
  view: ReplicaView, proposalId: string,
): Promise<number | null> {
  const versions = await view.versions('proposal', proposalId);
  const pub = versions
    .filter((v) => proposalStatus(v.data) === 'published')
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
  return pub[0]?.timestamp ?? null;
}

/** The decision poll for a proposal. Classic/ruleChange proposals have
 *  at most one (stageless) poll; non-classic proposals add stage polls
 *  whose ids start `${proposalId}|` — for those, callers get the newest
 *  stage poll when no stageless one exists. */
export async function decisionPoll(
  view: ReplicaView, proposalId: string,
): Promise<SignedObject<any> | undefined> {
  const polls = await view.heads('poll', (d) => d.proposalId === proposalId);
  const stageless = polls.filter((p) => !String(p.data.id).startsWith(`${proposalId}|`));
  if (stageless.length) return stageless[0];
  return polls.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))[0];
}

/** Honest-author grace: a poll stamped while an adoption's seal was
 *  still in transit is valid if its ruleSnapshot matches the rules
 *  derivable with the last RULE_ADOPTION_GRACE_MS of seals excluded.
 *  Cost: a stage poll can run under the pre-adoption rules for up to
 *  24 h after a seal lands. */
export const RULE_ADOPTION_GRACE_MS = 24 * 3600_000;

/**
 * effectiveRuleOverrides - the rulebook keys adopted rule-change votes
 * actually changed (the merged `ruleChange` payloads, in order of
 * decision-poll close time). Empty until a change is adopted: pages use
 * it to tell "(adopted rule)" from "(default)". Same derivation as
 * effectiveRules — the two are always consistent.
 */
export async function effectiveRuleOverrides(
  view: ReplicaView, communityId: string, at?: number,
): Promise<CommunityRulebook | undefined> {
  // A global vote is never binding, including proposed changes to its rules.
  if (communityId === 'global') return undefined;
  if (at !== undefined) view = historicalView(view, at);
  const members = await membersOf(view, communityId);
  const memberCount = Math.max(1, members.size);
  let book: Record<string, unknown> | undefined;

  const proposals = await view.heads('proposal', (d) => d.communityId === communityId && d.ruleChange);
  const applied: { at: number; change: Record<string, unknown> }[] = [];
  for (const p of proposals) {
    const poll = await decisionPoll(view, p.data.id);
    if (!poll) continue;
    const pd = poll.data;
    // A valid decision-close moves the effective end earlier — the
    // outcome counts it (canonicalClose makes the counted set final),
    // so adoption must too instead of waiting for raw endDate.
    const { effectiveEnd } =
      require('../governance/flow') as typeof import('../governance/flow');
    const effEnd = await effectiveEnd(view, poll);
    const closed =
      pd.status === 'CLOSED' || pd.status === 'ARCHIVED' ||
      effEnd <= (at ?? Date.now());
    if (!closed) continue;
    const optIds = new Map((pd.options ?? []).map((o: any) => [o.id, o.text]));
    let forCount = 0, againstCount = 0, ballotsCast = 0;
    if (pd.anonymous === true) {
      // Only sealed adoptions change rules: a partial anonymous tally
      // depends on which shares a replica happens to hold, so gating on
      // it makes the applied rules arrival-order dependent. The counted
      // set must be final (decision-close or the seal window) on
      // records whose own timestamp is <= `at` (the historical view
      // bounds that) before the change applies — for authors stamping
      // ruleSnapshot exactly as for validators checking it. Legacy
      // anonymous polls carry no `finality`, so seals can never exist
      // for them; they keep the pre-0.1.6 tally behaviour.
      const { anonTally, sealedCountedSet } =
        require('../voting/anon') as typeof import('../voting/anon');
      if (pd.finality === 'sealed') {
        const sc = await sealedCountedSet(view, 'poll', pd.id, at ?? Date.now());
        if (!sc?.final) continue;
      }
      const tally = await anonTally(
        view, 'poll', pd.id, (pd.endDate ? Date.parse(pd.endDate) : 0) + 1);
      ballotsCast = tally.choices.length;
      for (const c of tally.choices) {
        const sel = c.selections?.[0];
        const text = sel !== undefined ? optIds.get(sel) : undefined;
        if (text === 'For') forCount++;
        else if (text === 'Against') againstCount++;
      }
    } else {
      const ballots = await pollBallots(view, pd.id);
      ballotsCast = ballots.length;
      for (const b of ballots) {
        const sel = b.data.selections?.[0];
        const text = sel !== undefined ? optIds.get(sel) : undefined;
        if (text === 'For') forCount++;
        else if (text === 'Against') againstCount++;
      }
    }
    const snap = pd.ruleSnapshot;
    const rules = resolveCommunityRules(memberCount, snap ?? book);
    const eligibleCount = pd.eligibleVoterIds?.length ?? memberCount;
    const outcome = evaluateBinaryDecision({
      forCount, againstCount, ballotsCast,
      eligibleCount,
      quorumPercent: snap?.quorumPercent ?? rules.quorumPercent,
      approvalThreshold: ruleChangeThreshold(p.data.ruleChange, snap?.ruleChangeThresholdPercent ?? rules.ruleChangeThresholdPercent) / 100,
    });
    if (!outcome.passed) continue;
    // Guardrails (ADR 067): a payload written before they existed, or by
    // a client that skipped them, is held but never applies.
    if (checkRulebook(p.data.ruleChange).length > 0) continue;
    let change: Record<string, unknown> = p.data.ruleChange;
    // Guardrail 5: switching to named ballots applies only when every
    // member (not every voter) voted For.
    if (change.attributedVotes === true && forCount < eligibleCount) {
      const { attributedVotes: _dropped, ...rest } = change;
      change = rest;
    }
    applied.push({ at: Number.isFinite(effEnd) ? effEnd : (poll.timestamp ?? 0), change });
  }
  applied.sort((a, b) => a.at - b.at);
  for (const a of applied) book = { ...(book ?? {}), ...a.change };
  // Round three: in a place group only the adjustable settings ever apply
  // (a relabelled group's earlier adoptions stop applying too).
  if (book && await placeOf(view, communityId, at)) {
    const kept = Object.fromEntries(Object.entries(book)
      .filter(([k]) => (PLACE_ADJUSTABLE as readonly string[]).includes(k)));
    return Object.keys(kept).length ? kept as CommunityRulebook : undefined;
  }
  return book as CommunityRulebook | undefined;
}

/** The review poll members open when a group is reported for claiming
 *  a place without saying so (round three). */
export const placeReviewPollId = (communityId: string) => `moderation|community|${communityId}`;

export interface PlaceStatus {
  /** The place the group speaks for: its claim, or the group's own name
   *  when a review relabelled it. */
  name: string;
  via: 'claim' | 'review';
}

/**
 * placeOf - is this community a place group (ADR 079), and why. True when
 * its first version carries a place claim, or when the members' review
 * vote on a 'place-claim' report closed with more For than Against
 * (quorum per its rule snapshot). Derived from records only, so every
 * replica agrees; a relabel is permanent.
 */
export async function placeOf(
  view: ReplicaView, communityId: string, at?: number,
): Promise<PlaceStatus | null> {
  if (communityId === 'global') return null;
  const versions = await view.versions('community', communityId);
  if (!versions.length) return null;
  const first = versions.reduce((a, b) => ((a.timestamp ?? 0) <= (b.timestamp ?? 0) ? a : b));
  const claim = placeClaim(first.data);
  if (claim) return { name: claim.name, via: 'claim' };
  const poll = await view.head('poll', placeReviewPollId(communityId));
  if (!poll || poll.data.communityId !== communityId) return null;
  const end = Date.parse(poll.data.endDate ?? '');
  if (!Number.isFinite(end) || end > (at ?? Date.now())) return null;
  const optIds = new Map((poll.data.options ?? []).map((o: any) => [o.id, o.text]));
  let forCount = 0, againstCount = 0;
  const ballots = (await pollBallots(view, poll.data.id))
    .filter((b) => (b.timestamp ?? 0) <= end);
  for (const b of ballots) {
    const text = optIds.get(b.data.selections?.[0]);
    if (text === 'For') forCount++;
    else if (text === 'Against') againstCount++;
  }
  const outcome = evaluateBinaryDecision({
    forCount, againstCount, ballotsCast: ballots.length,
    eligibleCount: poll.data.eligibleVoterIds?.length ?? 0,
    quorumPercent: poll.data.ruleSnapshot?.quorumPercent ?? 0,
  });
  if (!outcome.passed) return null;
  return { name: String(first.data.name ?? 'this place'), via: 'review' };
}

/**
 * effectiveRules - ADR 025a derivation. Defaults overridden, in order of
 * decision-poll close time, by `ruleChange` payloads whose decision poll
 * is CLOSED (or past endDate) and passed: yes >= ruleChangeThresholdPercent
 * of votes cast AND quorum per its ruleSnapshot. No writeback.
 */
export async function effectiveRules(
  view: ReplicaView, communityId: string, at?: number,
): Promise<ResolvedCommunityRules> {
  const members = await membersOf(view, communityId, at);
  const memberCount = Math.max(1, members.size);
  // Base layer: the rulebook stored on the community record itself
  // (0.1.6 communities are created with NEW_COMMUNITY_RULES; a 0.1.5
  // record carries none and resolves classic). Adopted rule changes
  // layer over it; out-of-range stored values fall back per key.
  const stored = communityId === 'global' ? undefined
    : (await view.head('community', communityId))?.data?.rules as CommunityRulebook | undefined;
  const overrides = await effectiveRuleOverrides(view, communityId, at);
  // Round three: a place group runs the fixed place rulebook; only the
  // adjustable settings it adopted by vote (overrides is already
  // filtered to those) apply on top.
  if (await placeOf(view, communityId, at)) {
    return resolveCommunityRules(memberCount, { ...PLACE_RULES, ...(overrides ?? {}) });
  }
  const book = stored || overrides ? { ...(stored ?? {}), ...(overrides ?? {}) } : undefined;
  return resolveCommunityRules(memberCount, book as CommunityRulebook | undefined);
}

/** The rules deciding one proposal (see linksDecisionRules). */
export async function proposalRules(
  view: ReplicaView, proposal: { communityId?: unknown; linksChange?: unknown }, at?: number,
): Promise<ResolvedCommunityRules> {
  const communityId = proposal.communityId as string;
  const rules = await effectiveRules(view, communityId, at);
  if (proposal.linksChange === undefined) return rules;
  return linksDecisionRules(rules, !!(await placeOf(view, communityId, at)));
}

/** Latest valid non-withdrawn ballot per voter. */
export async function pollBallots(
  view: ReplicaView, pollId: string,
): Promise<SignedObject<any>[]> {
  const all = await view.heads('ballot', (d) => d.pollId === pollId);
  const poll = await view.head('poll', pollId);
  const communityId = poll?.data?.communityId as string | undefined;
  const byVoter = new Map<string, SignedObject<any>>();
  for (const h of all) {
    const voter = h.data.authorId as string;
    const versions = await dropUnloggedRetractions(
      view, communityId, await view.versions('ballot', `${pollId}|${voter}`));
    const head = resolveHead(versions).head;
    if (head && head.data.withdrawn !== true) byVoter.set(voter, head);
  }
  return [...byVoter.values()];
}

export async function electionBallots(
  view: ReplicaView, electionId: string,
): Promise<SignedObject<any>[]> {
  const all = await view.heads('election-ballot', (d) => d.electionId === electionId);
  const election = await view.head('election', electionId);
  const communityId = election?.data?.communityId as string | undefined;
  const byVoter = new Map<string, SignedObject<any>>();
  for (const h of all) {
    const voter = h.data.authorId as string;
    const versions = await dropUnloggedRetractions(
      view, communityId, await view.versions('election-ballot', `${electionId}|${voter}`));
    const head = resolveHead(versions).head;
    if (head && head.data.withdrawn !== true) byVoter.set(voter, head);
  }
  return [...byVoter.values()];
}
