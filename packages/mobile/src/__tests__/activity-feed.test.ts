/**
 * buildActivityFeed — the merged Home/Activity list: vote tiles,
 * updates about your content, and new proposals by other accounts,
 * one list newest-first with the catalogue polls last. One item per
 * vote: 'vote-opened' events a tile represents are dropped and a
 * 'vote-closing' folds into that tile as the "Closing soon" chip.
 */
import { buildActivityFeed, type FeedVoteItem } from '../node/api/home';
import type { ActivityItem, ActivityKind } from '../node/api/activity';
import type { ProposalSummary } from '../node/api/proposals';

jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
    },
  };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

const vote = (
  id: string, sortAt: FeedVoteItem['sortAt'],
  opts: { kind?: 'poll' | 'election' | 'gpoll'; communityId?: string | null } = {},
): FeedVoteItem => ({
  type: 'vote', key: `${opts.kind ?? 'poll'}:${id}`, kind: opts.kind ?? 'poll',
  nav: opts.kind === 'gpoll' ? 'gpoll' : 'vote', context: 'poll',
  id, title: `Vote ${id}`, communityId: opts.communityId ?? 'c1',
  sortAt, closing: false,
});

const evt = (
  kind: ActivityKind, screen: string, params: Record<string, unknown>,
  createdAt: string, communityId = 'c1',
): ActivityItem => ({ kind, message: `${kind} message`, screen, params, createdAt, communityId });

const prop = (
  id: string, authorId: string, updatedAt: string, communityId = 'c1',
): ProposalSummary => ({
  id, communityId, title: `Proposal ${id}`, summary: '', status: 'published',
  stage: 'voting', stageLabel: 'In a vote', outcome: null,
  authorId, updatedAt, decisionPollId: null,
});

const keys = (items: { key: string }[]) => items.map((i) => i.key);

it('folds vote-opened and vote-closing events into the tile — one item per vote', () => {
  const items = buildActivityFeed({
    votes: [vote('v1', '2026-01-05T00:00:00Z')],
    events: [
      evt('vote-opened', 'vote', { kind: 'poll', id: 'v1' }, '2026-01-06T00:00:00Z'),
      evt('vote-closing', 'vote', { kind: 'poll', id: 'v1' }, '2026-01-07T00:00:00Z'),
    ],
    proposals: [], me: 'me', cap: 20,
  });
  expect(keys(items)).toEqual(['poll:v1']);
  expect((items[0] as FeedVoteItem).closing).toBe(true);
});

it('keeps a vote event as its own row — under the vote key — when no tile exists', () => {
  const items = buildActivityFeed({
    votes: [],
    events: [
      evt('comment', 'vote', { kind: 'poll', id: 'v9' }, '2026-01-06T00:00:00Z'),
      evt('vote-closing', 'vote', { kind: 'poll', id: 'v9' }, '2026-01-05T00:00:00Z'),
    ],
    proposals: [], me: 'me', cap: 20,
  });
  // Both events share the vote's key — only the newest survives.
  expect(keys(items)).toEqual(['poll:v9']);
  expect(items[0].type).toBe('update');
  expect((items[0] as { message: string }).message).toBe('comment message');
});

it('adds proposals; your own come first (owner, 2026-12-21)', () => {
  const items = buildActivityFeed({
    votes: [], events: [],
    proposals: [prop('p1', 'other', '2026-01-04T00:00:00Z'), prop('p2', 'me', '2026-01-05T00:00:00Z')],
    me: 'me', cap: 20,
  });
  expect(keys(items)).toEqual(['proposal:p2', 'proposal:p1']);
  expect(items[0].type).toBe('proposal');
});

it('orders news newest first across kinds, updates about you first, catalogue polls last', () => {
  const items = buildActivityFeed({
    votes: [
      vote('old', '2026-01-01T00:00:00Z'),
      vote('new', '2026-01-05T00:00:00Z'),
      vote('g1', null, { kind: 'gpoll', communityId: 'global' }),
      vote('g2', null, { kind: 'gpoll', communityId: 'global' }),
    ],
    events: [evt('seconded', 'proposal', { id: 'p1' }, '2026-01-03T00:00:00Z')],
    proposals: [prop('p9', 'other', '2026-01-04T00:00:00Z')],
    me: 'me', cap: 20,
  });
  expect(keys(items)).toEqual([
    'act:seconded:p1:2026-01-03T00:00:00Z', 'poll:new', 'proposal:p9', 'poll:old',
    'gpoll:g1', 'gpoll:g2',
  ]);
});

it('caps the merged list', () => {
  const items = buildActivityFeed({
    votes: Array.from({ length: 25 }, (_, i) => vote(`v${i}`, `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`)),
    events: [], proposals: [], me: 'me', cap: 20,
  });
  expect(items).toHaveLength(20);
});

it('filters to one community; only Global gets the catalogue', () => {
  const base = {
    votes: [
      vote('a', '2026-01-05T00:00:00Z', { communityId: 'c1' }),
      vote('b', '2026-01-05T00:00:00Z', { communityId: 'c2' }),
      vote('g1', null, { kind: 'gpoll', communityId: 'global' }),
    ],
    events: [evt('comment', 'proposal', { id: 'p1' }, '2026-01-06T00:00:00Z', 'c1'),
             evt('comment', 'proposal', { id: 'p2' }, '2026-01-06T00:00:00Z', 'c2')],
    proposals: [prop('p3', 'other', '2026-01-04T00:00:00Z', 'c1'),
                prop('p4', 'other', '2026-01-04T00:00:00Z', 'c2')],
    me: 'me',
  };
  expect(keys(buildActivityFeed({ ...base, communityId: 'c1' })))
    .toEqual(['act:comment:p1:2026-01-06T00:00:00Z', 'poll:a', 'proposal:p3']);
  expect(keys(buildActivityFeed({ ...base, communityId: 'global' }))).toEqual(['gpoll:g1']);
});

it('orders mixed timestamps newest first and puts missing or invalid dates last', () => {
  const items = buildActivityFeed({
    votes: [
      vote('missing', null),
      vote('invalid', 'not a date'),
      vote('epoch', 0),
      vote('date', new Date('2026-01-02T00:00:00Z')),
      vote('numeric', Date.parse('2026-01-04T00:00:00Z')),
    ],
    proposals: [prop('iso', 'someone', '2026-01-03T00:00:00Z')],
    events: [], me: 'me',
  });
  expect(keys(items)).toEqual(['poll:numeric', 'proposal:iso', 'poll:date', 'poll:epoch', 'poll:missing', 'poll:invalid']);
});

it('skips apply: hidden keys are excluded', () => {
  const items = buildActivityFeed({
    votes: [vote('a', '2026-01-05T00:00:00Z'), vote('b', '2026-01-04T00:00:00Z')],
    events: [], proposals: [], me: 'me',
    skipped: new Set(['poll:a']), cap: 20,
  });
  expect(keys(items)).toEqual(['poll:b']);
});

it('adds growth suggestions after dated rows, under the same skip rules (ADR 066)', () => {
  const suggestion = (id: string, communityId: string, takenBy?: string) => ({
    id, level: 10, communityId, title: 'Lighten the agenda bar',
    summary: 'One second to get onto the agenda', reason: 'Silence is not consent',
    ruleChange: { agendaBar: 'one-second' as const }, takenBy,
  });
  const items = buildActivityFeed({
    votes: [vote('v1', '2026-01-05T00:00:00Z')],
    events: [], proposals: [], me: 'me',
    suggestions: [
      suggestion('growth-10', 'c1'),
      suggestion('growth-25', 'c1', 'prop7'),
      suggestion('growth-10', 'c2'),
    ],
    skipped: new Set(['growth:c2:growth-10']), cap: 20,
  });
  expect(keys(items)).toEqual(['poll:v1', 'growth:c1:growth-10', 'growth:c1:growth-25']);
  const taken = items[2];
  expect(taken.type).toBe('suggestion');
  expect((taken as { takenBy?: string }).takenBy).toBe('prop7');
});

it('scopes growth suggestions to the community feed', () => {
  const suggestion = { id: 'growth-10', level: 10, communityId: 'c1',
    title: 't', summary: 's', reason: 'r', ruleChange: {} };
  expect(keys(buildActivityFeed({
    votes: [], events: [], proposals: [], me: 'me',
    suggestions: [suggestion], communityId: 'c1', cap: 20,
  }))).toEqual(['growth:c1:growth-10']);
  expect(keys(buildActivityFeed({
    votes: [], events: [], proposals: [], me: 'me',
    suggestions: [suggestion], communityId: 'c2', cap: 20,
  }))).toEqual([]);
});

it('orders by relevance and urgency, the same rules as the desktop (core/feed/rank)', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const H = 3600_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const items = buildActivityFeed({
    votes: [
      { ...vote('later', iso(now - H)), endsAt: iso(now + 72 * H) },
      { ...vote('soon', iso(now - 48 * H)), endsAt: iso(now + 2 * H) },
      { ...vote('closed', iso(now - H)), endsAt: iso(now - 1) },
      vote('g1', null, { kind: 'gpoll', communityId: 'global' }),
      { ...vote('public-soon', iso(now), { communityId: 'not-mine' }), endsAt: iso(now + H) },
    ],
    meetings: [
      { type: 'meeting', key: 'meeting:now', id: 'now', title: 'Now', communityId: 'c1', startsAt: iso(now - H), endsAt: iso(now + H), sortAt: iso(now - H) },
      { type: 'meeting', key: 'meeting:tomorrow', id: 'tomorrow', title: 'Tomorrow', communityId: 'c1', startsAt: iso(now + 24 * H), endsAt: null, sortAt: iso(now + 24 * H) },
    ],
    events: [evt('comment', 'proposal', { id: 'p1' }, iso(now - 10 * 60_000))],
    proposals: [], me: 'me', joinedIds: new Set(['c1']), now, cap: 20,
  });
  // The update is about your content, so it comes first (your things take priority on the phone).
  expect(keys(items)).toEqual([
    `act:comment:p1:${iso(now - 10 * 60_000)}`,
    'meeting:now', 'poll:soon', 'meeting:tomorrow', 'poll:later',
    'poll:public-soon', 'gpoll:g1',
  ]);
});

it('your things come first: answered votes, your meetings, your proposals, updates about you', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const iso = (ms: number) => new Date(ms).toISOString();
  const items = buildActivityFeed({
    votes: [
      { ...vote('theirs-soon', iso(now)), endsAt: iso(now + 3600_000) },
      { ...vote('answered-later', iso(now)), endsAt: iso(now + 72 * 3600_000), answered: true },
    ],
    meetings: [
      { type: 'meeting', key: 'meeting:mine', id: 'mine', title: 'Mine', communityId: 'c1', startsAt: iso(now + 48 * 3600_000), endsAt: null, sortAt: iso(now), mine: true },
      { type: 'meeting', key: 'meeting:theirs', id: 'theirs', title: 'Theirs', communityId: 'c1', startsAt: iso(now + 3600_000), endsAt: null, sortAt: iso(now) },
    ],
    proposals: [prop('mine', 'me', iso(now - 1000)), prop('theirs', 'other', iso(now))],
    events: [], me: 'me', joinedIds: new Set(['c1']), now, cap: 20,
  });
  expect(keys(items)).toEqual([
    'meeting:mine', 'poll:answered-later', 'proposal:mine',
    'poll:theirs-soon', 'meeting:theirs', 'proposal:theirs',
  ]);
});
