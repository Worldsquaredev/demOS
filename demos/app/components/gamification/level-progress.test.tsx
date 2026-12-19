import React from 'react';
import { render } from '@testing-library/react';
import { GamificationProvider } from '@/contexts/GamificationContext';
import { LevelProgress } from './level-progress';

describe('level-progress', () => {
  it('renders without crashing', () => {
    render(<GamificationProvider><LevelProgress /></GamificationProvider>);
  });
});
