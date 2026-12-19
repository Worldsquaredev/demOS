import React from 'react';
import { render } from '@testing-library/react';
import { XPProgressBar } from './xp-progress-bar';

describe('xp-progress-bar', () => {
  it('renders without crashing', () => {
    render(<XPProgressBar level={3} progress={40} nextLevelXP={1000} />);
  });
});
