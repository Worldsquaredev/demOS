import React from 'react';
import { render } from '@testing-library/react';
import { UserLevelBadge } from './user-level-badge';

describe('user-level-badge', () => {
  it('renders without crashing', () => {
    render(<UserLevelBadge level={5} levelTitle="Voter" progressToNextLevel={40} />);
  });
});
