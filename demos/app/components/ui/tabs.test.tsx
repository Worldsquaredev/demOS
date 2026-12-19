import React from 'react';
import { render, screen } from '@testing-library/react';
import { Tabs } from './tabs';

describe('Tabs', () => {
  it('renders with basic structure', () => {
    render(<Tabs data-testid="tabs">Tab Content</Tabs>);
    
    const tabs = screen.getByTestId('tabs');
    expect(tabs).toBeInTheDocument();
    expect(tabs.tagName).toBe('DIV');
    expect(tabs).toHaveTextContent('Tab Content');
  });
  
  it('passes through custom props', () => {
    render(
      <Tabs 
        data-testid="custom-tabs"
        className="custom-class"
        id="tabs-id"
        role="tablist"
      >
        Tab Content
      </Tabs>
    );
    
    const tabs = screen.getByTestId('custom-tabs');
    expect(tabs).toHaveClass('custom-class');
    expect(tabs).toHaveAttribute('id', 'tabs-id');
    expect(tabs).toHaveAttribute('role', 'tablist');
  });
  
  it('renders multiple children correctly', () => {
    render(
      <Tabs data-testid="multi-tabs">
        <div>Tab 1</div>
        <div>Tab 2</div>
        <div>Tab 3</div>
      </Tabs>
    );
    
    const tabs = screen.getByTestId('multi-tabs');
    expect(tabs).toContainHTML('<div>Tab 1</div>');
    expect(tabs).toContainHTML('<div>Tab 2</div>');
    expect(tabs).toContainHTML('<div>Tab 3</div>');
  });
  
  it('handles empty children', () => {
    render(<Tabs data-testid="empty-tabs" />);
    
    const tabs = screen.getByTestId('empty-tabs');
    expect(tabs).toBeInTheDocument();
    expect(tabs).toBeEmptyDOMElement();
  });
  
  it('renders with custom styles', () => {
    render(
      <Tabs 
        data-testid="styled-tabs"
        style={{ padding: '10px', backgroundColor: 'blue' }}
      >
        Styled Content
      </Tabs>
    );
    
    const tabs = screen.getByTestId('styled-tabs');
    // Test that style attribute is applied to the DOM element
    expect(tabs).toHaveAttribute('style');
    expect(tabs.style.padding).toBe('10px');
    expect(tabs.style.backgroundColor).toBe('blue');
  });
});
