import React from 'react';
import { render } from '@testing-library/react';
import { GoalCelebration } from './GoalCelebration';

describe('GoalCelebration', () => {
  it('renders without crashing', () => {
    render(<GoalCelebration />);
  });
});
