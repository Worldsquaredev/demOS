/** @jest-environment node */
import { rankFeed, toMs, MEETING_DEFAULT_MS, type Rankable } from './rank';

const H = 3600_000;
const now = 1_800_000_000_000;
const keys = (xs: Rankable[]) => rankFeed(xs, now).map((x) => x.key);

describe('Home feed order (owner, 2026-12-21; same in both apps)', () => {
  it('meetings in progress first, then deadlines by time left, then news newest first; public content after', () => {
    expect(keys([
      { key: 'news-old', affiliated: true, at: now - 5 * H },
      { key: 'public-poll-soon', affiliated: false, deadline: now + 1 * H },
      { key: 'vote-3d', affiliated: true, deadline: now + 72 * H },
      { key: 'meeting-now', affiliated: true, meetingStart: now - H, meetingEnd: now + H },
      { key: 'news-new', affiliated: true, at: now - H },
      { key: 'meeting-tomorrow', affiliated: true, meetingStart: now + 24 * H, meetingEnd: now + 25 * H },
      { key: 'vote-2h', affiliated: true, deadline: now + 2 * H },
      { key: 'global-catalogue', affiliated: false },
      { key: 'public-news', affiliated: false, at: now },
      { key: 'review-due', affiliated: true, due: true },
    ])).toEqual([
      'meeting-now',
      'review-due', 'vote-2h', 'meeting-tomorrow', 'vote-3d',
      'news-new', 'news-old',
      'public-poll-soon',
      'public-news', 'global-catalogue',
    ]);
  });

  it('drops closed votes and ended meetings; a meeting without an end lasts two hours', () => {
    expect(keys([
      { key: 'closed', affiliated: true, deadline: now - 1 },
      { key: 'ended', affiliated: true, meetingStart: now - 3 * H, meetingEnd: now - H },
      { key: 'open-ended', affiliated: true, meetingStart: now - MEETING_DEFAULT_MS + 60_000 },
      { key: 'too-long-ago', affiliated: true, meetingStart: now - MEETING_DEFAULT_MS - 1 },
    ])).toEqual(['open-ended']);
  });

  it('two meetings in progress: the one ending sooner first; equal places keep their order', () => {
    expect(keys([
      { key: 'ends-later', affiliated: true, meetingStart: now - H, meetingEnd: now + 3 * H },
      { key: 'ends-sooner', affiliated: true, meetingStart: now - H, meetingEnd: now + H },
      { key: 'a', affiliated: true, at: now },
      { key: 'b', affiliated: true, at: now },
    ])).toEqual(['ends-sooner', 'ends-later', 'a', 'b']);
  });

  it('reads dates', () => {
    expect(toMs('2027-01-01T00:00:00Z')).toBe(Date.UTC(2027, 0, 1));
    expect(toMs(null)).toBeNull();
    expect(toMs('nope')).toBeNull();
  });
});
