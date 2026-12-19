import React from 'react';
import { render } from '@testing-library/react';
import { Button } from './button';

describe('Button', () => {
  it('renders as a button element', () => {
    const { getByRole } = render(<Button>Click Me</Button>);
    expect(getByRole('button')).toBeInTheDocument();
  });
});
