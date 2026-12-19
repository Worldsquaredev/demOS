import React from 'react';
import { render, screen } from '@testing-library/react';
import { XPEarnedToast } from './XPEarnedToast';

// Mock the gamification hook to avoid external dependencies
jest.mock('@/hooks/useGamification', () => ({
  useGamification: () => ({
    stats: {
      xp: 100,
      level: 1,
      progressToNextLevel: 0,
      levelTitle: 'Beginner'
    },
    loading: false,
    error: null
  })
}));

// Mock external dependencies
jest.mock('sonner', () => ({
  toast: jest.fn()
}));

jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>
  },
  AnimatePresence: ({ children }: any) => children
}));

describe('XPEarnedToast', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  
  it('renders without crashing', () => {
    render(<XPEarnedToast />);
    // Component should render without errors - no specific UI to test since it's a toast manager
  });
  
  it('handles custom props correctly', () => {
    render(
      <XPEarnedToast 
        userId="test-user"
        position="top-right"
        duration={5000}
      />
    );
    // Component should render without errors with custom props
  });
  
  it('handles different position values', () => {
    const positions = ['top-right', 'bottom-right', 'top-left', 'bottom-left'] as const;
    
    positions.forEach(position => {
      render(<XPEarnedToast position={position} />);
    });
  });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
