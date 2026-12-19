import React from 'react';
import { render } from '@testing-library/react';
import { MilestoneTracker } from './MilestoneTracker';

const milestones = [
  { id: 'm1', title: 'First steps', target: 10, current: 5, xpReward: 50, completed: false },
];

describe('MilestoneTracker', () => {
  it('renders without crashing', () => {
    render(<MilestoneTracker milestones={milestones as any} />);
  });
});
