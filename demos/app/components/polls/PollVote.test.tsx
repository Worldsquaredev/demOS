import React from 'react';
import { render } from '@testing-library/react';
import { PollVote } from './PollVote';

jest.mock('@/contexts/PollContext', () => ({
  usePollContext: () => ({
    vote: jest.fn(),
    hasVoted: jest.fn(() => false),
    getUserVote: jest.fn(() => null),
    getVotePercentage: jest.fn(() => 0),
    getOptionVoteCount: jest.fn(() => 0),
    getPollVoteCount: jest.fn(() => 0),
  }),
}));

jest.mock('@/hooks/useEventSubscription', () => ({
  useEventSubscription: jest.fn(() => ({ publish: jest.fn() })),
}));

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const poll = {
  id: 'poll-1',
  title: 'Test Poll',
  description: 'A test poll',
  options: [{ id: 'opt-1', text: 'Yes', _count: { votes: 0 } }],
  endDate: new Date(Date.now() + 86400000).toISOString(),
  createdAt: new Date().toISOString(),
  _count: { votes: 0 },
};

describe('PollVote', () => {
  it('renders without crashing', () => {
    render(<PollVote poll={poll as any} />);
  });
});
