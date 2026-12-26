/** @jest-environment node */
import {
  applyLinksChange, diffLinks, isLinksChange, isLinkUrl, linkLabel, normalizeLinkUrl,
} from '../records/links';
import { linksDecisionRules, resolveCommunityRules, NEW_COMMUNITY_RULES, PLACE_RULES } from '../records/rules';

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
