import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { renderHook, act } from '@testing-library/react';
import { usePolls } from './usePolls';

// The page→hook→API path for the Ended tab: usePolls must forward the
// `ended` state to /api/polls?state=ended, because the default feed
// drops endDate-expired polls server-side.

jest.mock('@/lib/events/event-service', () => ({
  eventService: { subscribe: jest.fn(() => () => {}), publish: jest.fn() },
}));

const past = new Date(Date.now() - 86_400_000).toISOString();
const apiPoll = (over: Record<string, unknown> = {}) => ({
  id: 'expired-1',
  title: 'Expired poll',
  status: 'PUBLISHED',
  isPublic: true,
  endDate: past,
  options: [{ id: 'a', text: 'A', voteCount: 0 }],
  totalVotes: 0,
  createdAt: new Date().toISOString(),
  ...over,
});

describe('usePolls fetchPolls — Ended tab wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global as any).fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => ({
        data: url.includes('state=ended') ? [apiPoll()] : [],
        pagination: { total: 1, page: 1, totalPages: 1 },
      }),
    }));
  });

  it('requests ?state=ended when the ended state is selected', async () => {
    const { result } = renderHook(() => usePolls());
    let polls: any[] = [];
    await act(async () => {
      polls = await result.current.fetchPolls(1, 10, null, null, 'ended');
    });
    const calledUrl = (global.fetch as jest.Mock).mock.calls[0][0] as string;
    expect(calledUrl).toContain('/api/polls?');
    expect(calledUrl).toContain('state=ended');
    // The stored expired poll comes back under the Ended tab.
    expect(polls.map((p) => p.id)).toEqual(['expired-1']);
    // And it is normalized to the ended shape the page filters on.
    expect(polls[0].endsAt).toBe(past);
  });

  it('does not send the state param for the default feed', async () => {
    const { result } = renderHook(() => usePolls());
    await act(async () => {
      await result.current.fetchPolls(1, 10);
    });
    const calledUrl = (global.fetch as jest.Mock).mock.calls[0][0] as string;
    expect(calledUrl).not.toContain('state=');
  });
});
