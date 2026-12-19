import React from 'react';
import { render } from '@testing-library/react';
import { XPProgressBar } from './XPProgressBar';

describe('XPProgressBar', () => {
  it('renders without crashing', () => {
    render(<XPProgressBar xp={4200} level={5} progressToNextLevel={20} xpToNextLevel={800} />);
  });
});
