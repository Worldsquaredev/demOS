import React from 'react';
import { render } from '@testing-library/react';
import { BadgesList } from './BadgesList';

describe('BadgesList', () => {
  it('renders without crashing', () => {
    render(<BadgesList badges={[]} />);
  });
});
