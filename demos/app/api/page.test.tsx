import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import Page from './page';

jest.mock('next/link', () => {
  return ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  );
});

describe('ApiPage', () => {
  it('states honestly that no public API exists', () => {
    render(<Page />);
    expect(screen.getByText(/No public API yet/i)).toBeInTheDocument();
    expect(screen.getByText(/does not currently offer a documented public API/i)).toBeInTheDocument();
  });

  it('documents no fictional endpoints or tokens', () => {
    render(<Page />);
    expect(screen.queryByText(/api\.demOS-platform\.com/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('links to the Charter', () => {
    render(<Page />);
    expect(screen.getByRole('link', { name: /The Charter/i })).toHaveAttribute('href', '/charter');
  });
});
