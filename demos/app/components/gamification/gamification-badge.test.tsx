import React from 'react';
import { render } from '@testing-library/react';
import { GamificationProvider } from '@/contexts/GamificationContext';
import { GamificationBadge } from './gamification-badge';

describe('gamification-badge', () => {
  it('renders without crashing', () => {
    render(<GamificationProvider><GamificationBadge /></GamificationProvider>);
  });
});
