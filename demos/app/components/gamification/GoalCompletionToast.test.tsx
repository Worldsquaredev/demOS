import React from 'react';
import { render } from '@testing-library/react';
import { GoalCompletionToast } from './GoalCompletionToast';

describe('GoalCompletionToast', () => {
  it('renders without crashing', () => {
    render(<GoalCompletionToast />);
  });
});
