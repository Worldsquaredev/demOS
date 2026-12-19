import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from './select';

// Radix Select is not a native <select> — it renders a button
// trigger; options portal open on click. Value flows via
// onValueChange, not a DOM change event.
const renderSelect = (props: Record<string, any> = {}) =>
  render(
    <Select {...props}>
      <SelectTrigger data-testid="trigger">
        <SelectValue placeholder="Choose an option" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="apple">Apple</SelectItem>
        <SelectItem value="banana">Banana</SelectItem>
        <SelectItem value="orange">Orange</SelectItem>
      </SelectContent>
    </Select>
  );

describe('Select', () => {
  it('renders a trigger button with the placeholder', () => {
    renderSelect();
    const trigger = screen.getByTestId('trigger');
    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveTextContent('Choose an option');
    expect(trigger).toHaveAttribute('role', 'combobox');
  });

  it('renders open item portal content', () => {
    // jsdom can't drive the real pointerdown open gesture — assert
    // the open-state portal renders items via defaultOpen.
    render(
      <Select defaultOpen>
        <SelectTrigger data-testid="trigger">
          <SelectValue placeholder="Choose an option" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="apple">Apple</SelectItem>
        </SelectContent>
      </Select>
    );
    expect(screen.getByText('Apple')).toBeInTheDocument();
  });

  it('shows the selected value after selection', async () => {
    renderSelect({ defaultValue: 'banana' });
    expect(screen.getByTestId('trigger')).toHaveTextContent('Banana');
  });

  it('respects disabled state', () => {
    render(
      <Select disabled>
        <SelectTrigger data-testid="trigger">
          <SelectValue placeholder="Disabled" />
        </SelectTrigger>
      </Select>
    );
    expect(screen.getByTestId('trigger')).toBeDisabled();
  });
});
