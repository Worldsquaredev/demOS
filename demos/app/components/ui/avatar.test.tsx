import React from 'react';
import { render, screen } from '@testing-library/react';
import { Avatar, AvatarImage, AvatarFallback } from './avatar';

describe('Avatar', () => {
  it('renders as div element with correct structure', () => {
    render(<Avatar data-testid="test-avatar">Test Content</Avatar>);
    
    const avatarElement = screen.getByTestId('test-avatar');
    expect(avatarElement).toBeInTheDocument();
    expect(avatarElement.tagName).toBe('DIV');
    expect(avatarElement).toHaveTextContent('Test Content');
  });
  
  it('applies default and custom classes correctly', () => {
    render(<Avatar data-testid="styled-avatar" className="custom-class">Content</Avatar>);
    
    const avatarElement = screen.getByTestId('styled-avatar');
    expect(avatarElement).toHaveClass('custom-class');
  });
  
  it('passes through additional props correctly', () => {
    render(
      <Avatar 
        data-testid="props-avatar"
        id="avatar-id"
        role="img"
        aria-label="User avatar"
      >
        Props Test
      </Avatar>
    );
    
    const avatarElement = screen.getByTestId('props-avatar');
    expect(avatarElement).toHaveAttribute('id', 'avatar-id');
    expect(avatarElement).toHaveAttribute('role', 'img');
    expect(avatarElement).toHaveAttribute('aria-label', 'User avatar');
  });
  
  it('handles empty content', () => {
    render(<Avatar data-testid="empty-avatar"></Avatar>);
    
    const avatarElement = screen.getByTestId('empty-avatar');
    expect(avatarElement).toBeInTheDocument();
    expect(avatarElement).toBeEmptyDOMElement();
  });
});
