import { readFileSync } from 'fs';
import { join } from 'path';
import { mergeFeed } from '../screens/merge-feed';

const item = (key: string) => ({ key });

it('is append-only: no removal and no reorder of visible tiles', () => {
  const visible = [item('poll:a'), item('poll:b')];
  // A background reload saw a newer poll first and 'a' dropped out
  // (e.g. answered elsewhere) — nothing on screen may move.
  const merged = mergeFeed(visible, [item('poll:c'), item('poll:b')], { cap: 8 });
  expect(merged.map((i) => i.key)).toEqual(['poll:a', 'poll:b', 'poll:c']);
});

it('keeps tiles answered this visit', () => {
  const visible = [item('poll:a'), item('poll:b')];
  // 'a' is now answered — the reload excludes it, the visit keeps it.
  expect(mergeFeed(visible, [item('poll:b')], { cap: 8 }).map((i) => i.key))
    .toEqual(['poll:a', 'poll:b']);
});

it('applies dismissals immediately, then keeps appending', () => {
  const visible = [item('poll:a'), item('poll:b')];
  const merged = mergeFeed(visible, [item('poll:c')],
    { dismissed: new Set(['poll:b']), cap: 8 });
  expect(merged.map((i) => i.key)).toEqual(['poll:a', 'poll:c']);
});

it('caps appends: only while the visible count is below the cap', () => {
  const next = Array.from({ length: 10 }, (_, i) => item(`poll:${i}`));
  expect(mergeFeed([], next, { cap: 8 })).toHaveLength(8);
  const full = [item('poll:a'), item('poll:b'), item('poll:c'), item('poll:d')];
  expect(mergeFeed(full, [item('poll:e')], { cap: 4 }).map((i) => i.key))
    .toEqual(['poll:a', 'poll:b', 'poll:c', 'poll:d']);
});

it('a fresh mount is just the next list capped', () => {
  const next = [item('gpoll:gpoll-01'), item('poll:a')];
  expect(mergeFeed([], next, { cap: 8 }).map((i) => i.key))
    .toEqual(['gpoll:gpoll-01', 'poll:a']);
});

it('the screen and the feed tile share the same extracted bodies', () => {
  const dir = join(__dirname, '..', 'screens');
  const feed = readFileSync(join(dir, 'activity-feed.tsx'), 'utf8');
  const vote = readFileSync(join(dir, 'vote.tsx'), 'utf8');
  const gpoll = readFileSync(join(dir, 'gpoll.tsx'), 'utf8');
  const voteBody = readFileSync(join(dir, 'vote-body.tsx'), 'utf8');
  const gpollBody = readFileSync(join(dir, 'gpoll-body.tsx'), 'utf8');
  // Feed tiles render the extracted bodies.
  expect(feed).toMatch(/import \{ VoteBody \} from '\.\/vote-body'/);
  expect(feed).toMatch(/import \{ GpollBody \} from '\.\/gpoll-body'/);
  expect(feed).toMatch(/<VoteBody kind=\{item\.kind/);
  expect(feed).toMatch(/<GpollBody id=\{item\.id\}/);
  // The pushed screens are thin wrappers around the same bodies.
  expect(vote).toMatch(/<VoteBody kind=\{kind\} id=\{id\}/);
  expect(gpoll).toMatch(/<GpollBody id=\{id\}/);
  // The cast calls live in the bodies — not duplicated in the tile.
  expect(voteBody).toContain('castAnonVote(kind, id');
  expect(voteBody).toContain('castAccountVote(kind, id');
  expect(gpollBody).toContain('answerGlobalPoll(id');
  expect(feed).not.toMatch(/castAnonVote|castAccountVote|answerGlobalPoll/);
});

it('feed rows: tap expands, swipe/TalkBack-action skips, Dismiss hides answered tiles', () => {
  const dir = join(__dirname, '..', 'screens');
  const feed = readFileSync(join(dir, 'activity-feed.tsx'), 'utf8');
  const voteBody = readFileSync(join(dir, 'vote-body.tsx'), 'utf8');
  const gpollBody = readFileSync(dir + '/gpoll-body.tsx', 'utf8');
  // The old dedicated skip button is gone; the skip lives on the row's
  // accessibility action and the right-swipe responder.
  expect(feed).not.toContain('Skip "');
  expect(feed).not.toContain('for today"}`');
  expect(feed).toContain("accessibilityActions={[{ name: 'skip', label: 'Skip for today' }]}");
  expect(feed).toContain("actionName === 'skip'");
  // Dismiss is wired through onDismiss on both bodies, and in each body
  // the Dismiss button is rendered above its Change button.
  expect(feed).toContain('onDismiss={() => dismiss(item)}');
  for (const [src, changeLabel] of [[gpollBody, 'Change answer'], [voteBody, 'Change my vote']]) {
    const dismissAt = src.indexOf('label="Dismiss"');
    const changeAt = src.indexOf(`label="${changeLabel}"`);
    expect(dismissAt).toBeGreaterThan(-1);
    expect(changeAt).toBeGreaterThan(-1);
    expect(dismissAt).toBeLessThan(changeAt);
    expect(src).toContain('onDismiss?: () => void');
  }
});
