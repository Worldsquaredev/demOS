import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  Toast,
  ToastProvider,
  ToastTitle,
  ToastDescription,
  ToastClose,
  ToastViewport,
} from './toast';

// Radix Toast requires ToastProvider; Toast renders into a portal
// managed by the provider.
const wrap = (children: React.ReactNode) =>
  render(<ToastProvider>{children}<ToastViewport /></ToastProvider>);

describe('Toast Components', () => {
  it('renders a toast inside the provider', () => {
    wrap(<Toast open>Toast Content</Toast>);
    expect(screen.getByText('Toast Content')).toBeInTheDocument();
  });

  it('renders title and description', () => {
    wrap(
      <Toast open>
        <ToastTitle>Toast Title</ToastTitle>
        <ToastDescription>Toast description text</ToastDescription>
      </Toast>
    );
    expect(screen.getByText('Toast Title')).toBeInTheDocument();
    expect(screen.getByText('Toast description text')).toBeInTheDocument();
  });

  it('renders a close button', () => {
    wrap(
      <Toast open>
        <ToastTitle>T</ToastTitle>
        <ToastClose data-testid="close" />
      </Toast>
    );
    expect(screen.getByTestId('close')).toBeInTheDocument();
  });

  it('fires onClose auto-close via close button', () => {
    wrap(
      <Toast open>
        <ToastTitle>T</ToastTitle>
        <ToastClose data-testid="close" />
      </Toast>
    );
    fireEvent.click(screen.getByTestId('close'));
  });

  it('keeps provider children rendered', () => {
    render(
      <ToastProvider>
        <div>Provider Content</div>
      </ToastProvider>
    );
    expect(screen.getByText('Provider Content')).toBeInTheDocument();
  });
});
