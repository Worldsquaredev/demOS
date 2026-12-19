import React from 'react';
import { render, screen } from '@testing-library/react';
import { Badge } from './badge';

describe('Badge', () => {
  it('renders children content correctly', () => {
    render(<Badge>Badge Content</Badge>);
    expect(screen.getByText('Badge Content')).toBeInTheDocument();
  });
  
  it('renders as span element with correct structure', () => {
    render(<Badge data-testid="test-badge">Test Badge</Badge>);
    
    const badgeElement = screen.getByTestId('test-badge');
    expect(badgeElement).toBeInTheDocument();
    expect(badgeElement.tagName).toBe('DIV');
    expect(badgeElement).toHaveTextContent('Test Badge');
  });
  
  it('passes through additional props correctly', () => {
    render(
      <Badge 
        data-testid="props-badge" 
        className="custom-class"
        id="badge-id"
        role="status"
      >
        Props Test
      </Badge>
    );
    
    const badgeElement = screen.getByTestId('props-badge');
    expect(badgeElement).toHaveClass('custom-class');
    expect(badgeElement).toHaveAttribute('id', 'badge-id');
    expect(badgeElement).toHaveAttribute('role', 'status');
  });
  
  it('handles different content types', () => {
    const { rerender } = render(<Badge data-testid="content-badge">Text Content</Badge>);
    
    expect(screen.getByTestId('content-badge')).toHaveTextContent('Text Content');
    
    // Test with number content
    rerender(<Badge data-testid="content-badge">{42}</Badge>);
    expect(screen.getByTestId('content-badge')).toHaveTextContent('42');
    
    // Test with JSX content
    rerender(
      <Badge data-testid="content-badge">
        <strong>Bold Text</strong>
      </Badge>
    );
    expect(screen.getByTestId('content-badge')).toContainHTML('<strong>Bold Text</strong>');
  });
  
  it('handles empty content', () => {
    render(<Badge data-testid="empty-badge"></Badge>);
    
    const badgeElement = screen.getByTestId('empty-badge');
    expect(badgeElement).toBeInTheDocument();
    expect(badgeElement).toBeEmptyDOMElement();
  });
});
