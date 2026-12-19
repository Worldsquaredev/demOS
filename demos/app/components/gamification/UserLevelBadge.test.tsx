import React from 'react';
import { render } from '@testing-library/react';
import { UserLevelBadge } from './UserLevelBadge';

describe('UserLevelBadge', () => {
  it('renders without crashing', () => {
    render(<UserLevelBadge level={1} />);
  });
});
