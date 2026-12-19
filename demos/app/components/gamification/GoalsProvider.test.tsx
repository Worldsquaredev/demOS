import React from 'react';
import { render } from '@testing-library/react';
import { GoalsProvider } from './GoalsProvider';

describe('GoalsProvider', () => {
  it('renders without crashing', () => {
    render(<GoalsProvider>{null}</GoalsProvider>);
  });
});
