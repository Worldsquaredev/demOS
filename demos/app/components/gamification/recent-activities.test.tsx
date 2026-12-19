import React from 'react';
import { render } from '@testing-library/react';
import { GamificationProvider } from '@/contexts/GamificationContext';
import { RecentActivities } from './recent-activities';

describe('recent-activities', () => {
  it('renders without crashing', () => {
    render(<GamificationProvider><RecentActivities /></GamificationProvider>);
  });
});
