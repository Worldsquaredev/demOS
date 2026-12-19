import React from 'react';
import { render } from '@testing-library/react';
import { StreakCounter } from './StreakCounter';

describe('StreakCounter', () => {
  it('renders without crashing', () => {
    render(<StreakCounter currentStreak={0} />);
  });
});
