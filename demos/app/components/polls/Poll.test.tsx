import React from 'react';
import { render } from '@testing-library/react';
import { Poll } from './Poll';

jest.mock('@/contexts/PollContext', () => ({
  usePollContext: () => ({ getPollVoteCount: () => 0, polls: [] }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));

const poll = {
  id: 'poll-1',
  title: 'Test Poll',
  description: 'A test poll',
  options: [{ id: 'opt-1', text: 'Yes', _count: { votes: 0 } }],
  endDate: new Date(Date.now() + 86400000).toISOString(),
  createdAt: new Date().toISOString(),
  _count: { votes: 0 },
};

describe('Poll', () => {
  it('renders without crashing', () => {
    render(<Poll poll={poll as any} />);
  });
});
