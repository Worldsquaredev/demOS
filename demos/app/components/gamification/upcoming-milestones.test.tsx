import React from 'react';
import { render } from '@testing-library/react';
import { GamificationProvider } from '@/contexts/GamificationContext';
import { UpcomingMilestones } from './upcoming-milestones';

describe('upcoming-milestones', () => {
  it('renders without crashing', () => {
    render(<GamificationProvider><UpcomingMilestones /></GamificationProvider>);
  });
});
