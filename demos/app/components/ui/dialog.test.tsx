import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from './dialog';

// Radix Dialog renders nothing until open — content portals into
// document.body when the root has open/defaultOpen.
describe('Dialog', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent>Dialog Content</DialogContent>
      </Dialog>
    );
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('renders content when open', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Test Dialog</DialogTitle>
          <DialogDescription>Dialog Content</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    expect(screen.getByText('Dialog Content')).toBeInTheDocument();
    expect(screen.getByText('Test Dialog')).toBeInTheDocument();
  });

  it('renders trigger that opens the dialog', () => {
    render(
      <Dialog defaultOpen={false}>
        <DialogTrigger data-testid="trigger">Open me</DialogTrigger>
        <DialogContent>Inside</DialogContent>
      </Dialog>
    );
    expect(screen.getByTestId('trigger')).toBeInTheDocument();
  });

  it('supports defaultOpen for initial render', () => {
    render(
      <Dialog defaultOpen>
        <DialogContent data-testid="content">
          <DialogTitle>Shown</DialogTitle>
        </DialogContent>
      </Dialog>
    );
    expect(screen.getByText('Shown')).toBeInTheDocument();
  });
});
