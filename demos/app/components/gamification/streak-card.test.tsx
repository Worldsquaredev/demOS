import React from 'react';
import { render } from '@testing-library/react';
import { StreakCard } from './streak-card';

describe('streak-card', () => {
  it('renders without crashing', () => {
    render(<StreakCard />);
  });
});
