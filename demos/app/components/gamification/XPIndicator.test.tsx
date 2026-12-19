import React from 'react';
import { render, screen } from '@testing-library/react';
import { XPIndicator } from './XPIndicator';

// Module-level mutable state so the hoisted mock can vary per test
let mockState = { stats: null as any, loading: false, error: null as any };

jest.mock('@/hooks/useGamification', () => ({
  useGamification: () => mockState,
}));

const baseStats = {
  level: 5,
  xp: 4200,
  progressToNextLevel: 20,
  xpToNextLevel: 800,
};

describe('XPIndicator', () => {
  beforeEach(() => {
    mockState = { stats: baseStats, loading: false, error: null };
  });

  it('renders level and progress', () => {
    render(<XPIndicator />);
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getAllByText(/%/)[0]).toHaveTextContent('20%');
  });

  it('shows loading skeleton when loading', () => {
    mockState = { stats: null, loading: true, error: null };
    const { container } = render(<XPIndicator />);
    // Skeleton renders divs with the pulse/muted skeleton classes,
    // not role="status"
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });
});
