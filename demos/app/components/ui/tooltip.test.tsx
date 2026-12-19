import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from './tooltip';

// Radix requires TooltipProvider around any Tooltip usage, and
// TooltipContent only mounts when the tooltip is open (defaultOpen
// renders it into a portal).
describe('Tooltip Components', () => {
  it('renders trigger within provider', () => {
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger data-testid="trigger">Hover me</TooltipTrigger>
          <TooltipContent>Tooltip content</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );

    const trigger = screen.getByTestId('trigger');
    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveTextContent('Hover me');
  });

  it('renders content when open (via defaultOpen)', () => {
    render(
      <TooltipProvider>
        <Tooltip defaultOpen>
          <TooltipTrigger data-testid="trigger">Hover me</TooltipTrigger>
          <TooltipContent data-testid="content">Tooltip content</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );

    expect(screen.getByTestId('trigger')).toBeInTheDocument();
    // Content portals into the document when open; Radix may render
    // a second hidden copy for aria-describedby
    expect(screen.getAllByText('Tooltip content').length).toBeGreaterThan(0);
  });

  it('handles click events on the trigger', () => {
    const handleClick = jest.fn();
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger data-testid="trigger" onClick={handleClick}>
            Clickable
          </TooltipTrigger>
          <TooltipContent>content</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );

    fireEvent.click(screen.getByTestId('trigger'));
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('renders nested content when open', () => {
    render(
      <TooltipProvider>
        <Tooltip defaultOpen>
          <TooltipTrigger data-testid="trigger">
            <span>Complex trigger</span>
          </TooltipTrigger>
          <TooltipContent>
            <div>
              <strong>Bold text</strong>
              <p>Paragraph content</p>
            </div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );

    expect(screen.getByTestId('trigger')).toContainHTML('<span>Complex trigger</span>');
    expect(screen.getAllByText('Bold text').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Paragraph content').length).toBeGreaterThan(0);
  });
});
