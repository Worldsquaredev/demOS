import React from 'react';
import { render, screen } from '@testing-library/react';
import { Progress } from './progress';

const indicator = (container: HTMLElement) =>
  container.querySelector('[style*="translateX"]') as HTMLElement;

describe('Progress', () => {
  it('renders as a progressbar with correct value and max', () => {
    const { container } = render(<Progress value={50} max={100} data-testid="test-progress" />);

    const progressElement = screen.getByTestId('test-progress');
    expect(progressElement).toBeInTheDocument();
    // Radix renders div[role=progressbar]; value is expressed via the
    // indicator's translateX offset (-50% = half filled)
    expect(progressElement).toHaveAttribute('role', 'progressbar');
    expect(progressElement).toHaveAttribute('aria-valuemax', '100');
    expect(progressElement).toHaveAttribute('aria-valuemin', '0');
    expect(indicator(container).style.transform).toBe('translateX(-50%)');
  });

  it('handles different progress values correctly', () => {
    const { container, rerender } = render(<Progress value={0} data-testid="progress" />);

    expect(indicator(container).style.transform).toBe('translateX(-100%)');

    rerender(<Progress value={75} data-testid="progress" />);
    expect(indicator(container).style.transform).toBe('translateX(-25%)');

    rerender(<Progress value={100} data-testid="progress" />);
    expect(indicator(container).style.transform).toBe('translateX(-0%)');
  });

  it('supports custom max values', () => {
    render(<Progress value={30} max={50} data-testid="custom-max" />);

    const progressElement = screen.getByTestId('custom-max');
    expect(progressElement).toHaveAttribute('aria-valuemax', '50');
    expect(progressElement).toHaveAttribute('data-max', '50');
  });

  it('uses default values when not specified', () => {
    const { container } = render(<Progress data-testid="default-progress" />);

    const progressElement = screen.getByTestId('default-progress');
    expect(progressElement).toHaveAttribute('aria-valuemax', '100');
    // No value → indicator fully hidden
    expect(indicator(container).style.transform).toBe('translateX(-100%)');
  });
});
