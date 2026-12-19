import React from 'react';
import { render } from '@testing-library/react';
import { ProgressOverview } from './ProgressOverview';

describe('ProgressOverview', () => {
  it('renders without crashing', () => {
    render(<ProgressOverview stats={null} loading={false} />);
  });
});
