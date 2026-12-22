/**
 * Home feed merge (ADR 046 presentation): the Activity list holds open
 * polls and elections from unmuted joined communities and the global
 * catalogue polls last — one list, one row format. A row leaves the
 * feed once it is answered or skipped; a skip is device-local and never
 * removes the poll from its community.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import { _setUnlockedForTests } from '../node/account';
import { _storage } from '../node/node';
import {
  createCommunity, castAnonVote, getVote, listGlobalPolls,
} from '../node/api';
import { createPoll } from '../node/api/votes';
import { homeContent, browseCataloguePolls } from '../node/api/home';
import {
  setCommunityMuted, skipFeedItem,
  COMMUNITY_MUTES_KEY, FEED_SKIPS_KEY, POLL_DISMISSALS_KEY,
} from '../node/api/mutes';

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
      __map: m,
    },
  };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const AS = (require('@react-native-async-storage/async-storage') as any).default;

const clearSkips = async () => {
  await AS.removeItem(FEED_SKIPS_KEY);
  await AS.removeItem(POLL_DISMISSALS_KEY);
};

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}
const asAccount = (a: Acct) =>
  _setUnlockedForTests({ device: a.device, accountId: a.accountId, displayName: a.accountId });

describe('homeContent feed', () => {
  it('lists a new community poll before the catalogue polls, and drops skipped rows', async () => {
    await clearSkips();
    const a = await mkAcct('feed-order');
    asAccount(a);
    const community = await createCommunity('Feed order check');
    const poll = await createPoll(community.id, {
      title: 'Feed order poll', options: ['Yes', 'No'], publish: true,
    });

    const feed = (await homeContent()).feed;
    const mineIdx = feed.findIndex((i) => i.key === `poll:${poll.id}`);
    const catIdx = feed.findIndex((i) => i.key === 'gpoll:gpoll-01');
    expect(mineIdx).toBeGreaterThanOrEqual(0);
    expect(catIdx).toBeGreaterThanOrEqual(0);
    expect(mineIdx).toBeLessThan(catIdx);
    // The catalogue follows in its fixed order.
    expect(feed[catIdx + 1]?.key).toBe('gpoll:gpoll-02');
    expect(feed[catIdx]?.communityId).toBe('global');

    await skipFeedItem('gpoll:gpoll-01');
    const afterSkip = (await homeContent()).feed.map((i) => i.key);
    expect(afterSkip).not.toContain('gpoll:gpoll-01');
    expect(afterSkip).toContain('gpoll:gpoll-02');
    expect(afterSkip).toContain(`poll:${poll.id}`);

    await skipFeedItem(`poll:${poll.id}`);
    const afterBoth = (await homeContent()).feed.map((i) => i.key);
    expect(afterBoth).not.toContain(`poll:${poll.id}`);
  });

  it('an answered poll stays, first, until it closes (owner, 2026-12-21: your things take priority)', async () => {
    await clearSkips();
    const a = await mkAcct('feed-answered');
    asAccount(a);
    const community = await createCommunity('Feed answered check');
    const poll = await createPoll(community.id, {
      title: 'Answered poll', options: ['Yes', 'No'], publish: true,
    });
    const detail = await getVote('poll', poll.id);
    const optionId = detail.options[0].id;
    await castAnonVote('poll', poll.id, { selections: [optionId] });

    const feed = (await homeContent()).feed;
    expect(feed[0].key).toBe(`poll:${poll.id}`);
    expect((feed[0] as { answered?: boolean }).answered).toBe(true);
  });

  it('the cap keeps showing the next poll after a skip', async () => {
    await clearSkips();
    const a = await mkAcct('feed-cap');
    asAccount(a);
    const community = await createCommunity('Feed cap check');
    const polls = [];
    for (let i = 0; i < 21; i++) {
      polls.push(await createPoll(community.id, {
        title: `Cap poll ${i}`, options: ['Yes', 'No'], publish: true,
      }));
    }
    // Owner, 2026-12-21: votes closing soonest lead (core/feed/rank); the
    // feed caps at 20, so one of the 21 polls sits just outside.
    const feed = (await homeContent()).feed;
    const keys = feed.map((i) => i.key);
    expect(keys).toHaveLength(20);
    const ends = feed.map((i) => Date.parse(String((i as { endsAt?: string }).endsAt)));
    for (let i = 1; i < ends.length; i++) expect(ends[i]).toBeGreaterThanOrEqual(ends[i - 1]);
    const outside = polls.map((p) => `poll:${p.id}`).find((k) => !keys.includes(k))!;
    expect(outside).toBeDefined();

    await skipFeedItem(keys[0]);
    const keys2 = (await homeContent()).feed.map((i) => i.key);
    expect(keys2).not.toContain(keys[0]);
    // Skipping the first row surfaces the next poll inside the cap.
    expect(keys2.slice(0, 20)).toContain(outside);
  });

  it('muting the global community mutes the catalogue polls too', async () => {
    await clearSkips();
    await AS.removeItem(COMMUNITY_MUTES_KEY);
    const a = await mkAcct('feed-mute');
    asAccount(a);
    expect((await homeContent()).feed.some((i) => i.type === 'vote' && i.kind === 'gpoll')).toBe(true);
    await setCommunityMuted('global', true);
    const keys = (await homeContent()).feed.map((i) => i.key);
    expect(keys.some((k) => k.startsWith('gpoll:'))).toBe(false);
    await setCommunityMuted('global', false);
  });

  it('exposes the whole catalogue for Browse, emptied by a global mute', async () => {
    await AS.removeItem(COMMUNITY_MUTES_KEY);
    const a = await mkAcct('feed-browse');
    asAccount(a);
    const { gpolls } = await homeContent();
    expect(gpolls.map((p) => p.id)).toEqual((await listGlobalPolls()).polls.map((p) => p.id));

    await setCommunityMuted('global', true);
    expect((await homeContent()).gpolls).toEqual([]);
    await setCommunityMuted('global', false);
  });

  it('browseCataloguePolls: All/Open list in order, Ended hides, search filters', () => {
    const polls = [
      { id: 'p1', question: 'Best part of an ordinary day?' },
      { id: 'p2', question: 'Favorite color?' },
    ];
    expect(browseCataloguePolls(polls, 'all', '').map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(browseCataloguePolls(polls, 'open', '').map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(browseCataloguePolls(polls, 'ended', '')).toEqual([]);
    expect(browseCataloguePolls(polls, 'all', 'COLOR').map((p) => p.id)).toEqual(['p2']);
    expect(browseCataloguePolls(polls, 'open', '  missing  ')).toEqual([]);
  });

  it('the catalogue stays in the community list data regardless of skips', async () => {
    const a = await mkAcct('feed-catalogue');
    asAccount(a);
    await skipFeedItem('gpoll:gpoll-01');
    // A skip only touches the feed — listGlobalPolls is untouched.
    const { polls } = await listGlobalPolls();
    expect(polls.map((p) => p.id)).toContain('gpoll-01');
    expect(polls[0].id).toBe('gpoll-01');
    await clearSkips();
  });
});
