import { readFileSync } from 'fs';
import { join } from 'path';
import { mergeFeed } from './merge-feed';

const item = (key: string) => ({ key, id: key.split(':')[1], title: key, href: '/', communityId: 'c' });

describe('mergeFeed', () => {
  it('is append-only: no removal and no reorder of visible tiles', () => {
    const visible = [item('poll:a'), item('poll:b')];
    const merged = mergeFeed(visible, [item('poll:c'), item('poll:b')], { cap: 8 });
    expect(merged.map((i) => i.key)).toEqual(['poll:a', 'poll:b', 'poll:c']);
  });

  it('keeps tiles answered this visit', () => {
    const visible = [item('poll:a'), item('poll:b')];
    expect(mergeFeed(visible, [item('poll:b')], { cap: 8 }).map((i) => i.key))
      .toEqual(['poll:a', 'poll:b']);
  });

  it('applies dismissals immediately', () => {
    const visible = [item('poll:a'), item('poll:b')];
    const merged = mergeFeed(visible, [item('poll:c')],
      { dismissed: new Set(['poll:b']), cap: 8 });
    expect(merged.map((i) => i.key)).toEqual(['poll:a', 'poll:c']);
  });

  it('caps appends: only while the visible count is below the cap', () => {
    const next = Array.from({ length: 10 }, (_, i) => item(`poll:${i}`));
    expect(mergeFeed([], next, { cap: 4 })).toHaveLength(4);
    const full = [item('poll:a'), item('poll:b'), item('poll:c'), item('poll:d')];
    expect(mergeFeed(full, [item('poll:e')], { cap: 4 }).map((i) => i.key))
      .toEqual(['poll:a', 'poll:b', 'poll:c', 'poll:d']);
  });
});

describe('feed tile shares the screen ballot components', () => {
  const appRoot = join(__dirname, '..');
  const feed = readFileSync(join(appRoot, 'components/community/global-polls.tsx'), 'utf8');
  const page = readFileSync(join(appRoot, 'polls/[id]/page.tsx'), 'utf8');
  const gpollPage = readFileSync(join(appRoot, 'components/polls/gpoll-page.tsx'), 'utf8');
  const body = readFileSync(join(appRoot, 'components/polls/poll-vote-body.tsx'), 'utf8');
  const gpollBody = readFileSync(join(appRoot, 'components/polls/gpoll-body.tsx'), 'utf8');

  it('tiles expand into PollVoteBody / GpollBody', () => {
    expect(feed).toContain("<PollVoteBody id={p.id} bare />");
    expect(feed).toContain("<GpollBody id={p.id} bare />");
    expect(feed).toContain('aria-expanded');
    expect(feed).toContain('aria-controls');
    expect(feed).toContain('Open full page');
  });

  it('the full pages render the same extracted bodies', () => {
    expect(page).toContain('<PollVoteBody id={id} />');
    expect(gpollPage).toContain('<GpollBody id={id} />');
    // The cast calls live in the bodies — the tile file has none
    // (its only vote fetch is the read-only own-vote GET).
    expect(body).toMatch(/method:\s*"POST"/);
    expect(gpollBody).toContain('/api/global-polls/');
    expect(feed).not.toMatch(/method:\s*"POST"/);
  });
});
