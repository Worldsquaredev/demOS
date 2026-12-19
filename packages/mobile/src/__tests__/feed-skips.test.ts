/**
 * Feed skips (`demos.feed-skips`): a skip hides the item until the next
 * local midnight and it reappears the next day; the third skip hides it
 * permanently. The retired `demos.poll-dismissals` list migrates once
 * to `{ count: 1, until: next midnight }` and is then removed.
 */
import {
  FEED_SKIPS_KEY, POLL_DISMISSALS_KEY,
  feedSkipHides, getFeedSkips, getHiddenFeedKeys, nextLocalMidnight, skipFeedItem,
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
    },
  };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const AS = (require('@react-native-async-storage/async-storage') as any).default;

beforeEach(async () => {
  await AS.removeItem(FEED_SKIPS_KEY);
  await AS.removeItem(POLL_DISMISSALS_KEY);
});

it('a skip hides the item until the next local midnight, then it reappears', async () => {
  const now = Date.now();
  await skipFeedItem('poll:p1');
  const skip = (await getFeedSkips())['poll:p1'];
  expect(skip.count).toBe(1);
  expect(skip.until).toBe(nextLocalMidnight(now));
  // Hidden now, hidden just before midnight, visible once the day turns.
  expect(feedSkipHides(skip, now)).toBe(true);
  expect(feedSkipHides(skip, skip.until - 1)).toBe(true);
  expect(feedSkipHides(skip, skip.until)).toBe(false);
  expect(feedSkipHides(skip, skip.until + 3_600_000)).toBe(false);
});

it('the second and third skips count — the third hides permanently', async () => {
  await skipFeedItem('poll:p2');
  await skipFeedItem('poll:p2');
  await skipFeedItem('poll:p2');
  const skip = (await getFeedSkips())['poll:p2'];
  expect(skip.count).toBe(3);
  // Count 3 hides forever — even long past `until`.
  expect(feedSkipHides(skip, skip.until + 365 * 86_400_000)).toBe(true);
  expect(await getHiddenFeedKeys(skip.until + 365 * 86_400_000)).toContain('poll:p2');
});

it('getHiddenFeedKeys lists only currently hidden keys', async () => {
  await skipFeedItem('poll:stay');
  const today = Date.now();
  expect(await getHiddenFeedKeys(today)).toEqual(new Set(['poll:stay']));
  const tomorrow = nextLocalMidnight(today) + 1;
  expect(await getHiddenFeedKeys(tomorrow)).toEqual(new Set());
});

it('migrates demos.poll-dismissals once, then removes the old key', async () => {
  await AS.setItem(POLL_DISMISSALS_KEY, JSON.stringify(['poll:a', 'gpoll:gpoll-01']));
  const skips = await getFeedSkips();
  expect(Object.keys(skips).sort()).toEqual(['gpoll:gpoll-01', 'poll:a']);
  for (const s of Object.values(skips)) {
    expect(s.count).toBe(1);
    expect(s.until).toBe(nextLocalMidnight());
  }
  expect(await AS.getItem(POLL_DISMISSALS_KEY)).toBeNull();
  // A later read keeps the migrated map — the migration ran once.
  expect(await getFeedSkips()).toEqual(skips);
});

it('an existing feed-skips map wins and still clears the old key', async () => {
  await skipFeedItem('poll:new');
  await AS.setItem(POLL_DISMISSALS_KEY, JSON.stringify(['poll:old']));
  const skips = await getFeedSkips();
  expect(Object.keys(skips)).toEqual(['poll:new']);
  expect(await AS.getItem(POLL_DISMISSALS_KEY)).toBeNull();
});
