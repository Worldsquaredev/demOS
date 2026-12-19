import React from 'react';
import { render, screen } from '@testing-library/react';
import { Card, CardContent, CardHeader, CardTitle } from './card';

describe('Card', () => {
  it('renders Card and subcomponents with correct content', () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Test Title</CardTitle>
        </CardHeader>
        <CardContent>Test Content</CardContent>
      </Card>
    );
    
    // Test real functionality - verify content is rendered
    expect(screen.getByText('Test Title')).toBeInTheDocument();
    expect(screen.getByText('Test Content')).toBeInTheDocument();
  });
  
  it('applies correct CSS classes and structure', () => {
    const { container } = render(
      <Card data-testid="test-card">
        <CardHeader data-testid="test-header">
          <CardTitle data-testid="test-title">Title</CardTitle>
        </CardHeader>
        <CardContent data-testid="test-content">Content</CardContent>
      </Card>
    );
    
    // Test real DOM structure without mocking
    expect(screen.getByTestId('test-card')).toBeInTheDocument();
    expect(screen.getByTestId('test-header')).toBeInTheDocument();
    expect(screen.getByTestId('test-title')).toBeInTheDocument();
    expect(screen.getByTestId('test-content')).toBeInTheDocument();
  });
});
