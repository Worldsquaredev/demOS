import React from 'react';
import { render, screen } from '@testing-library/react';
import { Icons } from './icons';

// icons.tsx exports the `Icons` catalog (Lucide components + a custom
// logo). `Icon` is only a TYPE alias for LucideIcon — not a component.
describe('Icons catalog', () => {
  it('exposes the expected icon set', () => {
    const expected = [
      'logo', 'close', 'spinner', 'chevronLeft', 'chevronRight',
      'trash', 'post', 'page', 'media', 'settings', 'billing',
      'ellipsis', 'add', 'warning', 'user', 'arrowRight', 'help',
      'laptop', 'sun', 'moon', 'lock', 'key', 'bell', 'creditCard',
      'check', 'vote',
    ];
    expected.forEach(key => {
      expect((Icons as Record<string, unknown>)[key]).toBeDefined();
    });
  });

  it('renders the custom logo icon as an svg', () => {
    const LogoIcon = Icons.logo;
    const { container } = render(<LogoIcon data-testid="logo" />);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('renders a Lucide icon with forwarded props', () => {
    const CheckIcon = Icons.check;
    const { container } = render(<CheckIcon data-testid="check" className="w-4 h-4" />);
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveClass('w-4');
    expect(svg).toHaveClass('h-4');
  });

  it('renders vote and user icons', () => {
    const { container } = render(
      <>
        <Icons.vote data-testid="vote" />
        <Icons.user data-testid="user" />
      </>
    );
    expect(container.querySelectorAll('svg').length).toBe(2);
  });
});
