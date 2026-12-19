import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Input } from './input';

describe('Input', () => {
  it('renders as an input element with correct attributes', () => {
    render(<Input placeholder="Test placeholder" data-testid="test-input" />);
    
    const input = screen.getByRole('textbox');
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute('placeholder', 'Test placeholder');
    expect(screen.getByTestId('test-input')).toBeInTheDocument();
  });
  
  it('handles user input correctly', () => {
    render(<Input data-testid="user-input" />);
    
    const input = screen.getByTestId('user-input') as HTMLInputElement;
    
    // Test real user interaction
    fireEvent.change(input, { target: { value: 'Hello World' } });
    expect(input.value).toBe('Hello World');
    
    // Test clearing input
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
  });
  
  it('supports different input types', () => {
    render(<Input type="email" data-testid="email-input" />);
    
    const input = screen.getByTestId('email-input');
    expect(input).toHaveAttribute('type', 'email');
  });
  
  it('can be disabled', () => {
    render(<Input disabled data-testid="disabled-input" />);
    
    const input = screen.getByTestId('disabled-input');
    expect(input).toBeDisabled();
  });
});
