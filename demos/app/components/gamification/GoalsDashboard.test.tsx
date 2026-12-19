import React from 'react';
import { render } from '@testing-library/react';
import { GoalsDashboard } from './GoalsDashboard';

describe('GoalsDashboard', () => {
  it('renders without crashing', () => {
    render(<GoalsDashboard />);
  });
});
