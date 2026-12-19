import React from 'react';
import { render, screen } from '@testing-library/react';
import { Skeleton } from './skeleton';

describe('Skeleton', () => {
  it('renders with basic structure', () => {
    render(<Skeleton data-testid="skeleton" />);
    
    const skeleton = screen.getByTestId('skeleton');
    expect(skeleton).toBeInTheDocument();
    expect(skeleton.tagName).toBe('DIV');
  });
  
  it('applies default styles', () => {
    render(<Skeleton data-testid="skeleton" />);

    const skeleton = screen.getByTestId('skeleton');
    // Tailwind skeleton: pulse animation, muted background, rounded corners
    expect(skeleton).toHaveClass('animate-pulse');
    expect(skeleton).toHaveClass('bg-muted');
    expect(skeleton).toHaveClass('rounded-md');
  });
  
  it('passes through custom props', () => {
    render(
      <Skeleton 
        data-testid="custom-skeleton"
        className="custom-class"
        id="skeleton-id"
        role="presentation"
      />
    );
    
    const skeleton = screen.getByTestId('custom-skeleton');
    expect(skeleton).toHaveClass('custom-class');
    expect(skeleton).toHaveAttribute('id', 'skeleton-id');
    expect(skeleton).toHaveAttribute('role', 'presentation');
  });
  
  it('merges className while keeping base styles', () => {
    render(
      <Skeleton
        data-testid="styled-skeleton"
        className="my-custom"
        style={{ width: '100px', height: '50px' }}
      />
    );

    const skeleton = screen.getByTestId('styled-skeleton');
    // Custom classes merge with the base skeleton classes; inline
    // styles pass through untouched
    expect(skeleton).toHaveClass('animate-pulse');
    expect(skeleton).toHaveClass('bg-muted');
    expect(skeleton).toHaveClass('my-custom');
    expect(skeleton.style.width).toBe('100px');
    expect(skeleton.style.height).toBe('50px');
  });
  
  it('renders with children when provided', () => {
    render(
      <Skeleton data-testid="skeleton-with-children">
        <span>Loading content</span>
      </Skeleton>
    );
    
    const skeleton = screen.getByTestId('skeleton-with-children');
    expect(skeleton).toContainHTML('<span>Loading content</span>');
  });
});
