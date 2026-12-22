import { pollsFeedItems, browseCataloguePolls } from './polls-feed';
import { gpollById } from '../../lib/core/gpolls';
import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Dashboard polls feed (ADR 046 merge): open community polls newest
 * first, then the global catalogue polls — a row leaves the feed only
 * when answered or dismissed. The cap is applied after filtering so a
 * dismissal surfaces the next poll.
 */
describe('pollsFeedItems', () => {
  const catalogue = [
    { id: 'gpoll-01', question: 'Q1', answered: false },
    { id: 'gpoll-02', question: 'Q2', answered: true },
  ];

  it('lists open community polls before the catalogue, all linking to /polls/', () => {
    const items = pollsFeedItems({
      communityPolls: [
        { id: 'p1', title: 'New poll', communityId: 'c1' },
        { id: 'p2', title: 'Loose poll', communityId: null },
      ],
      cataloguePolls: catalogue,
      dismissed: new Set(),
      cap: 10,
    });
    expect(items.map((i) => i.key)).toEqual(['poll:p1', 'gpoll:gpoll-01']);
    expect(items.every((i) => i.href.startsWith('/polls/'))).toBe(true);
    expect(items[1].communityId).toBe('global');
  });

  it('drops answered and dismissed polls', () => {
    const items = pollsFeedItems({
      communityPolls: [
        { id: 'p1', title: 'Answered', communityId: 'c1', answered: true },
        { id: 'p2', title: 'Dismissed', communityId: 'c1' },
        { id: 'p3', title: 'Open', communityId: 'c1' },
      ],
      cataloguePolls: catalogue,
      dismissed: new Set(['poll:p2', 'gpoll:gpoll-02']),
      cap: 10,
    });
    expect(items.map((i) => i.key)).toEqual(['poll:p3', 'gpoll:gpoll-01']);
  });

  it('muted communities hide their polls; muting global hides the catalogue too', () => {
    const items = pollsFeedItems({
      communityPolls: [
        { id: 'p1', title: 'Muted poll', communityId: 'c1' },
        { id: 'p2', title: 'Loud poll', communityId: 'c2' },
        { id: 'p3', title: 'Global poll', communityId: 'global' },
      ],
      cataloguePolls: catalogue,
      dismissed: new Set(),
      muted: new Set(['c1', 'global']),
      cap: 10,
    });
    expect(items.map((i) => i.key)).toEqual(['poll:p2']);
  });

  it('an anonymous ballot counts as answered, a withdrawn one does not', () => {
    // PollsFeed marks answered from GET /polls/[id]/vote: anonymous
    // ballots in any state other than 'none' and not withdrawn.
    const items = pollsFeedItems({
      communityPolls: [
        { id: 'anon-in-flight', title: 'Voted anonymously', communityId: 'c1', answered: true },
        { id: 'anon-withdrawn', title: 'Withdrew', communityId: 'c1', answered: false },
      ],
      cataloguePolls: [],
      dismissed: new Set(),
      cap: 10,
    });
    expect(items.map((i) => i.key)).toEqual(['poll:anon-withdrawn']);
  });

  it('applies the cap after filtering so a dismissal surfaces the next poll', () => {
    const communityPolls = Array.from({ length: 5 }, (_, i) => ({
      id: `p${i}`, title: `Poll ${i}`, communityId: 'c1',
    }));
    const before = pollsFeedItems({ communityPolls, cataloguePolls: [], dismissed: new Set(), cap: 4 });
    expect(before.map((i) => i.id)).toEqual(['p0', 'p1', 'p2', 'p3']);
    const after = pollsFeedItems({ communityPolls, cataloguePolls: [], dismissed: new Set(['poll:p0']), cap: 4 });
    expect(after.map((i) => i.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('lists growth suggestions under the same skip rules, taken-up ones linking to the proposal', () => {
    const suggestions = [
      { id: 'growth-10', communityId: 'c1', title: 'Lighten the agenda bar',
        summary: 's', reason: 'r', ruleChange: { agendaBar: 'one-second' } },
      { id: 'growth-25', communityId: 'c1', title: 'Switch to majority',
        summary: 's', reason: 'r', ruleChange: {}, takenBy: 'prop9' },
      { id: 'growth-10', communityId: 'c-muted', title: 'Muted', summary: 's', reason: 'r', ruleChange: {} },
    ];
    const items = pollsFeedItems({
      communityPolls: [{ id: 'p1', title: 'Poll', communityId: 'c1' }],
      cataloguePolls: [], suggestions,
      dismissed: new Set(['growth:c1:growth-10']),
      muted: new Set(['c-muted']),
      cap: 10,
    });
    expect(items.map((i) => i.key)).toEqual(['poll:p1', 'growth:c1:growth-25']);
    expect(items[1].suggestion?.takenBy).toBe('prop9');
    expect(items[1].href).toBe('/proposals/prop9');
  });
});

describe('browseCataloguePolls (/polls)', () => {
  const catalogue = [
    { id: 'gpoll-01', question: 'Best part of an ordinary day?', answered: true },
    { id: 'gpoll-02', question: 'Favorite color?', answered: false },
  ];

  it('lists the catalogue in order under All and Active, never Upcoming/Ended/Drafts/Created', () => {
    for (const tab of ['all', 'active'] as const) {
      expect(browseCataloguePolls({ polls: catalogue, tab, query: '', tagActive: false }).map((p) => p.id))
        .toEqual(['gpoll-01', 'gpoll-02']);
    }
    for (const tab of ['upcoming', 'ended', 'drafts', 'created'] as const) {
      expect(browseCataloguePolls({ polls: catalogue, tab, query: '', tagActive: false })).toEqual([]);
    }
  });

  it('Participated keeps only answered catalogue polls', () => {
    expect(browseCataloguePolls({ polls: catalogue, tab: 'participated', query: '', tagActive: false })
      .map((p) => p.id)).toEqual(['gpoll-01']);
  });

  it('a tag filter or a muted global community hides the catalogue', () => {
    expect(browseCataloguePolls({ polls: catalogue, tab: 'all', query: '', tagActive: true })).toEqual([]);
    expect(browseCataloguePolls({ polls: catalogue, tab: 'all', query: '', tagActive: false, muted: new Set(['global']) }))
      .toEqual([]);
    expect(browseCataloguePolls({ polls: catalogue, tab: 'all', query: '', tagActive: false, muted: new Set(['other']) })
      .map((p) => p.id)).toEqual(['gpoll-01', 'gpoll-02']);
  });

  it('the title search applies to the question', () => {
    expect(browseCataloguePolls({ polls: catalogue, tab: 'all', query: 'COLOR', tagActive: false })
      .map((p) => p.id)).toEqual(['gpoll-02']);
  });
});

describe('polls/[id] dispatch', () => {
  it('recognises catalogue ids and routes them to the poll layout', () => {
    expect(gpollById('gpoll-01')?.question).toBeTruthy();
    expect(gpollById('gpoll-20')?.question).toBeTruthy();
    expect(gpollById('not-a-gpoll')).toBeUndefined();
    const source = readFileSync(join(__dirname, '..', 'polls', '[id]', 'page.tsx'), 'utf8');
    expect(source).toContain('gpollById(id)');
    expect(source).toContain('<GpollPage');
  });
});

describe('respond-by reminder (5b/F)', () => {
  const NOW = Date.parse('2026-12-20T12:00:00Z');
  it('marks unanswered polls inside the reminder window', () => {
    const items = pollsFeedItems({
      communityPolls: [{
        id: 'p1', title: 't', communityId: 'c1',
        endDate: new Date(NOW + 2 * 3600_000).toISOString(),
        reminderHoursBefore: 24,
      }],
      cataloguePolls: [], dismissed: new Set(), cap: 4, now: NOW,
    });
    expect(items[0].respondBy).toBeTruthy();
    // Outside the window (too early) or answered: no reminder.
    const early = pollsFeedItems({
      communityPolls: [{
        id: 'p2', title: 't', communityId: 'c1',
        endDate: new Date(NOW + 48 * 3600_000).toISOString(),
        reminderHoursBefore: 24,
      }],
      cataloguePolls: [], dismissed: new Set(), cap: 4, now: NOW,
    });
    expect(early[0].respondBy).toBeUndefined();
    const off = pollsFeedItems({
      communityPolls: [{
        id: 'p3', title: 't', communityId: 'c1',
        endDate: new Date(NOW + 2 * 3600_000).toISOString(),
        reminderHoursBefore: 0,
      }],
      cataloguePolls: [], dismissed: new Set(), cap: 4, now: NOW,
    });
    expect(off[0].respondBy).toBeUndefined();
  });
});

describe('Home Activity order (owner, 2026-12-21; the same rules as the phone, lib/core/feed/rank)', () => {
  it('meetings now, then deadlines by time left, then news; public content after your groups', () => {
    const now = Date.parse('2026-12-21T12:00:00Z');
    const H = 3600_000;
    const iso = (ms: number) => new Date(ms).toISOString();
    const items = pollsFeedItems({
      communityPolls: [
        { id: 'later', title: 'Later', communityId: 'c1', endDate: iso(now + 72 * H) },
        { id: 'soon', title: 'Soon', communityId: 'c1', endDate: iso(now + 2 * H) },
        { id: 'closed', title: 'Closed', communityId: 'c1', endDate: iso(now - 1) },
        { id: 'pub', title: 'Public', communityId: 'other', endDate: iso(now + H) },
      ],
      cataloguePolls: [{ id: 'gpoll-01', question: 'Q1', answered: false }],
      meetings: [
        { id: 'm-now', title: 'Now', communityId: 'c1', start: iso(now - H), end: iso(now + H) },
        { id: 'm-tomorrow', title: 'Tomorrow', communityId: 'c1', start: iso(now + 24 * H) },
      ],
      updates: [{ key: 'act:comment:1', message: 'A reply', href: '/proposals/p1', communityId: 'c1', at: iso(now - 600_000) }],
      affiliatedIds: new Set(['c1']),
      dismissed: new Set(), cap: 20, now,
    });
    expect(items.map((i) => i.key)).toEqual([
      'meeting:m-now', 'poll:soon', 'meeting:m-tomorrow', 'poll:later', 'act:comment:1',
      'poll:pub', 'gpoll:gpoll-01',
    ]);
  });
});

describe('My stuff and Activity on Home (owner, 2026-12-21)', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const iso = (ms: number) => new Date(ms).toISOString();
  const items = pollsFeedItems({
    communityPolls: [
      { id: 'answered-open', title: 'A', communityId: 'c1', answered: true, endDate: iso(now + 3600_000) },
      { id: 'answered-no-end', title: 'B', communityId: 'c1', answered: true },
      { id: 'answered-closed', title: 'C', communityId: 'c1', answered: true, endDate: iso(now - 1) },
      { id: 'mine-made', title: 'D', communityId: 'c1', createdById: 'me', endDate: iso(now + 7200_000) },
      { id: 'theirs', title: 'E', communityId: 'c1', createdById: 'them', endDate: iso(now + 7200_000) },
    ],
    cataloguePolls: [{ id: 'gpoll-01', question: 'Q1', answered: true }],
    meetings: [
      { id: 'm-mine', title: 'Mine', communityId: 'c1', start: iso(now + 3600_000), createdById: 'me' },
      { id: 'm-theirs', title: 'Theirs', communityId: 'c1', start: iso(now + 3600_000), createdById: 'them' },
    ],
    updates: [
      { key: 'act:reply', message: 'A reply to you', href: '/p/1', communityId: 'c1', at: iso(now), mine: true },
      { key: 'proposal:x', message: 'New proposal: X', href: '/p/x', communityId: 'c1', at: iso(now) },
    ],
    affiliatedIds: new Set(['c1']), me: 'me', dismissed: new Set(), cap: 50, now,
  });
  const mine = items.filter((i) => i.mine).map((i) => i.key);
  const others = items.filter((i) => !i.mine).map((i) => i.key);

  it('yours: polls you made or answered (until they close), meetings you set up, news about your things', () => {
    expect(mine).toEqual(['poll:answered-open', 'meeting:m-mine', 'poll:mine-made', 'act:reply']);
  });
  it('everything else goes to Activity, and nothing appears in both', () => {
    expect(others).toEqual(['meeting:m-theirs', 'poll:theirs', 'proposal:x']);
    expect(mine.filter((k) => others.includes(k))).toEqual([]);
  });
  it('answered polls with no closing date, closed ones and answered catalogue polls leave', () => {
    for (const k of ['poll:answered-no-end', 'poll:answered-closed', 'gpoll:gpoll-01']) expect(items.map((i) => i.key)).not.toContain(k);
  });
});
