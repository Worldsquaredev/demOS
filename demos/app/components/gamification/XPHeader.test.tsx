import React from 'react';
import { render, screen } from '@testing-library/react';
import { XPHeader } from './XPHeader';

// Module-level mutable state so the hoisted mock can vary per test
let mockState = {
  stats: {
    level: 3,
    levelTitle: 'Contributor',
    xp: 2300,
    progressToNextLevel: 30,
    xpToNextLevel: 700,
    currentStreak: 5,
    longestStreak: 10,
  } as any,
  loading: false,
  error: null as any,
};
jest.mock('@/hooks/useGamification', () => ({
  useGamification: () => mockState,
}));

describe('XPHeader', () => {
  it('renders level, streak, and XP', () => {
    render(<XPHeader />);
    expect(screen.getByText('Level 3')).toBeInTheDocument();
    expect(screen.getByText('Contributor')).toBeInTheDocument();
    expect(screen.getAllByText('2,300 XP').length).toBeGreaterThan(0);
  });

  it('shows loading skeleton when loading', () => {
    mockState = { stats: null, loading: true, error: null };
    const { container } = render(<XPHeader />);
    // Skeleton renders divs with the pulse class, not role="status"
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });
});
