import React from 'react';
import { render } from '@testing-library/react';
import { LeaderboardRank } from './LeaderboardRank';

describe('LeaderboardRank', () => {
  it('renders without crashing', () => {
    render(<LeaderboardRank rank={3} totalUsers={100} />);
  });
});
