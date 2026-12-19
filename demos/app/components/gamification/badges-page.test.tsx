import React from 'react';
import { render } from '@testing-library/react';
import { BadgesPage } from './badges-page';

describe('badges-page', () => {
  it('renders without crashing', () => {
    render(<BadgesPage />);
  });
});
