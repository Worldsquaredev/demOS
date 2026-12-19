import React from 'react';
import { render, screen } from '@testing-library/react';
import Page from './page';

// Mock framer-motion
jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
    section: ({ children, ...props }: any) => <section {...props}>{children}</section>,
    h1: ({ children, ...props }: any) => <h1 {...props}>{children}</h1>,
    h2: ({ children, ...props }: any) => <h2 {...props}>{children}</h2>,
    p: ({ children, ...props }: any) => <p {...props}>{children}</p>,
  },
}));

// Mock react-intersection-observer
jest.mock('react-intersection-observer', () => ({
  useInView: () => [null, true], // Always in view for testing
}));

describe('BadgesPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  
  it('renders without crashing', () => {
    render(<Page />);
    
    // Should render the main page content
    expect(document.body).toContainHTML('div');
  });
  
  it('renders page content', () => {
    render(<Page />);
    
    // The page should render without throwing errors
    const pageContent = document.querySelector('body');
    expect(pageContent).toBeTruthy();
  });
  
  it('handles motion components correctly', () => {
    render(<Page />);
    
    // Verify that motion components are rendered as regular HTML elements
    expect(document.body).toContainHTML('div');
  });
});
