/** @jest-environment node */
import {
  applyLinksChange, diffLinks, isLinksChange, isLinkUrl, linkLabel, normalizeLinkUrl,
} from '../records/links';
import { linksDecisionRules, resolveCommunityRules, NEW_COMMUNITY_RULES, PLACE_RULES } from '../records/rules';
import { communityLinks } from './links';
import * as outcomeModule from './outcome';
import type { ReplicaView } from '../records/types';

const slack = { url: 'https://maple.slack.com' };
const discord = { url: 'https://discord.gg/abc', label: 'Chat' };

describe('link addresses', () => {
  it.each([
    'https://maple.slack.com', 'https://teams.microsoft.com/l/team/19%3a?x=1', 'https://discord.gg/abc#top',
  ])('accepts %s', (url) => expect(isLinkUrl(url)).toBe(true));

  it.each([
    'http://slack.com', 'javascript:alert(1)', 'slack://open', 'https://user@evil.example',
    'https://evil.example\\@slack.com', 'https://localhost', 'https://a.example/ b', '', 7,
  ])('rejects %s', (url) => expect(isLinkUrl(url)).toBe(false));

  it('adds https to a bare address but never rewrites another scheme', () => {
    expect(normalizeLinkUrl(' maple.slack.com ')).toBe(slack.url);
    expect(normalizeLinkUrl('javascript:alert(1)')).toBe('javascript:alert(1)');
    expect(normalizeLinkUrl('chat.example.org:8443')).toBe('https://chat.example.org:8443');
    expect(normalizeLinkUrl('chat.example.org:8443/room')).toBe('https://chat.example.org:8443/room');
    expect(isLinkUrl(normalizeLinkUrl('tel:12345'))).toBe(false);
  });

  it.each([
    [70000, false], [0, false], [443, true], [8443, true],
  ])('validates explicit port %s', (port, expected) => {
    expect(isLinkUrl(`https://example.invalid:${port}/`)).toBe(expected);
  });

  it('names a link by its label, service or host', () => {
    expect(linkLabel(discord)).toBe('Chat');
    expect(linkLabel(slack)).toBe('Slack');
    expect(linkLabel({ url: 'https://teams.microsoft.com/l/x' })).toBe('Microsoft Teams');
    expect(linkLabel({ url: 'https://forum.example.org' })).toBe('forum.example.org');
    expect(linkLabel({ url: 'https://slack.com.evil.example' })).toBe('slack.com.evil.example');
  });
});

describe('link changes', () => {
  it('adds, renames and removes', () => {
    const renamed = { ...slack, label: 'Work' };
    expect(applyLinksChange([slack, discord], { set: [renamed], remove: [discord.url] })).toEqual([renamed]);
    expect(diffLinks([slack, discord], [renamed])).toEqual({ set: [renamed], remove: [discord.url] });
    expect(diffLinks([slack], [slack])).toBeNull();
  });

  it.each([
    {}, { set: [] }, { set: [{ url: 'ftp://a.example' }] }, { set: [{ ...slack, extra: 1 }] },
    { set: [{ ...slack, label: 'x'.repeat(41) }] }, { remove: 'https://a.example' }, { add: [slack] },
    { set: Array.from({ length: 11 }, (_, i) => ({ url: `https://a${i}.example` })) },
  ])('rejects %j', (change) => expect(isLinksChange(change)).toBe(false));
});

describe('how link changes are decided', () => {
  const method = (book: any, place = false) =>
    linksDecisionRules(resolveCommunityRules(3, book), place).decisionMethod;

  it('is consent unless the group chose another method', () => {
    expect(method(NEW_COMMUNITY_RULES)).toBe('consent');
    expect(method(undefined)).toBe('consent');
    expect(method(PLACE_RULES, true)).toBe('consent');
    expect(method({ ...NEW_COMMUNITY_RULES, decisionMethod: 'majority' })).toBe('majority');
  });
});

describe('challenged link changes', () => {
  const first = 'https://a.example.org';
  const second = 'https://b.example.org';
  const read = (outcomes: Record<string, object>, changes: Record<string, object>) => {
    const spy = jest.spyOn(outcomeModule, 'proposalOutcome')
      .mockImplementation(async (_v, id) => outcomes[id] as any);
    const heads = async () => Object.entries(changes)
      .map(([id, linksChange]) => ({ data: { id, linksChange } }));
    return communityLinks({ heads } as any, 'c1').finally(() => spy.mockRestore());
  };

  it('never applies a rejected change because its challenge failed', async () => {
    const { links } = await read(
      { p1: { state: 'confirmed', closedAt: 2, unchallenged: { state: 'not-adopted', closedAt: 1 } } },
      { p1: { set: [{ url: first }] } });
    expect(links).toEqual([]);
  });

  it('keeps an adoption at its own date, so a later change still wins', async () => {
    const { links } = await read({
      p1: { state: 'confirmed', closedAt: 3, unchallenged: { state: 'adopted', closedAt: 1 } },
      p2: { state: 'adopted', closedAt: 2 },
    }, { p1: { set: [{ url: first }] }, p2: { remove: [first], set: [{ url: second }] } });
    expect(links).toEqual([{ url: second }]);
  });

  it('replays real outcomes in adoption order after a challenge is confirmed', async () => {
    const now = Date.parse('2026-12-26T00:00:00Z');
    const day = 86_400_000;
    const poll = (proposalId: string, stage: string, daysAgo: number) => ({
      type: 'poll', id: `${proposalId}|${stage}`, proposalId, communityId: 'c1',
      endDate: new Date(now - daysAgo * day).toISOString(), status: 'CLOSED',
    });
    const records = [
      { type: 'community', id: 'c1', rules: { decisionMethod: 'consent' } },
      { type: 'proposal', id: 'p1', communityId: 'c1', status: 'published', linksChange: { set: [{ url: first }] } },
      { type: 'proposal', id: 'p2', communityId: 'c1', status: 'published',
        linksChange: { remove: [first], set: [{ url: second }] } },
      poll('p1', 'consent', 8),
      poll('p2', 'consent', 4),
      { type: 'challenge', id: 'p1|challenge', proposalId: 'p1' },
      poll('p1', 'challenge-vote', 1),
    ].map((data) => ({ cid: data.id, data, timestamp: now - 10 * day }));
    const find = (type: string, id: string) => records.find((r) => r.data.type === type && r.data.id === id);
    const view = {
      head: async (type: string, id: string) => find(type, id),
      heads: async (type: string, filter?: (data: unknown) => boolean) =>
        records.filter((r) => r.data.type === type && (!filter || filter(r.data))),
      versions: async (type: string, id: string) => records.filter((r) => r.data.type === type && r.data.id === id),
    } as ReplicaView;
    expect(await outcomeModule.proposalOutcome(view, 'p1', now)).toMatchObject({
      state: 'confirmed', closedAt: now - day,
      unchallenged: { state: 'adopted', closedAt: now - 8 * day },
    });
    expect(await outcomeModule.proposalOutcome(view, 'p2', now)).toMatchObject({
      state: 'adopted', closedAt: now - 4 * day,
    });
    expect(await communityLinks(view, 'c1', now)).toEqual({ links: [{ url: second }], pending: [] });
  });
});
