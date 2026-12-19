import React from 'react';
import { render, screen } from '@testing-library/react';
import { ActivityFeed } from './ActivityFeed';

describe('ActivityFeed', () => {
  it('renders activities passed as props', () => {
    render(
      <ActivityFeed
        activities={[
          { id: 'a1', type: 'VIEWED_POLL', description: 'Viewed a poll', xpEarned: 5, timestamp: new Date('2025-01-01T00:00:00Z'), metadata: {} },
        ]}
        loading={false}
        error={null}
      />
    );
  });
});
