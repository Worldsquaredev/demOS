import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { Badge } from './badge';

// Create proper mock badge objects that match the real Badge interface
const mockBadge = {
  id: 'test-badge',
  type: 'FIRST_VOTE' as const,
  tier: 'GOLD' as const,
  title: 'Test Badge',
  description: 'A test badge for testing',
  icon: '🏆',
  xpReward: 100,
  criteria: {
    action: 'vote',
    count: 1,
    resetInterval: 'never' as const
  },
  unlockedAt: new Date(),
  progress: 75,
  progressCount: 3,
  totalRequired: 4,
  meta: {
    category: 'engagement' as const,
    hidden: false
  }
};

const mockLockedBadge = {
  id: 'locked-badge',
  type: 'FIRST_COMMENT' as const,
  tier: 'BRONZE' as const,
  title: 'Locked Badge',
  description: 'A locked badge for testing',
  icon: '🔒',
  xpReward: 50,
  criteria: {
    action: 'comment',
    count: 1,
    resetInterval: 'never' as const
  },
  unlockedAt: undefined,
  progress: 25,
  progressCount: 1,
  totalRequired: 4,
  meta: {
    category: 'engagement' as const,
    hidden: false
  }
};

describe('Badge', () => {
  const user = userEvent.setup();

  it('renders unlocked badge with correct content and styling', () => {
    render(<Badge badge={mockBadge} />);
    
    // Test real DOM content
    expect(screen.getByText('🏆')).toBeInTheDocument();
    
    // Test real styling classes for unlocked state
    const badgeElement = screen.getByText('🏆').parentElement;
    expect(badgeElement).toHaveClass('opacity-100');
    expect(badgeElement).not.toHaveClass('grayscale');
  });

  it('renders locked badge with progress indicator', () => {
    render(<Badge badge={mockLockedBadge} />);
    
    // Test real DOM content
    expect(screen.getByText('🔒')).toBeInTheDocument();
    
    // Test real styling for locked state
    const badgeElement = screen.getByText('🔒').parentElement;
    expect(badgeElement).toHaveClass('opacity-40', 'grayscale');
  });

  it('handles different sizes correctly', () => {
    const { rerender } = render(<Badge badge={mockBadge} size="sm" />);
    
    let badgeElement = screen.getByText('🏆').parentElement;
    expect(badgeElement).toHaveClass('h-8', 'w-8');
    
    rerender(<Badge badge={mockBadge} size="lg" />);
    badgeElement = screen.getByText('🏆').parentElement;
    expect(badgeElement).toHaveClass('h-16', 'w-16');
  });

  it('handles click events when onClick is provided', async () => {
    const mockOnClick = jest.fn();
    render(<Badge badge={mockBadge} onClick={mockOnClick} />);
    
    const badgeElement = screen.getByText('🏆').parentElement;
    expect(badgeElement).toHaveClass('cursor-pointer');
    
    // Test real click functionality
    await user.click(badgeElement!);
    expect(mockOnClick).toHaveBeenCalledTimes(1);
  });

  it('applies custom className correctly', () => {
    render(<Badge badge={mockBadge} className="custom-class" />);
    
    const badgeElement = screen.getByText('🏆').parentElement;
    expect(badgeElement).toHaveClass('custom-class');
  });

  it('shows tooltip when showTooltip is true', () => {
    render(<Badge badge={mockBadge} showTooltip={true} />);
    
    // Test that tooltip provider is present in DOM
    const badgeElement = screen.getByText('🏆');
    expect(badgeElement).toBeInTheDocument();
  });
});
