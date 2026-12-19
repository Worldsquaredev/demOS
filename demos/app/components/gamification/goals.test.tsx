import React from 'react';
import { render } from '@testing-library/react';
import { GamificationProvider } from '@/contexts/GamificationContext';
import { Goals } from './goals';

describe('goals', () => {
  it('renders without crashing', () => {
    render(<GamificationProvider><Goals /></GamificationProvider>);
  });
});
