import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { CollapsedByDefault, Section, SettingsGroup } from './section';

// Owner, 2026-12-21: on the Settings page every panel starts collapsed.
test('a Settings panel opens from its title bar; subsections inside are open', () => {
  render(<CollapsedByDefault>
    <SettingsGroup id="g" title="Network"><Section id="s" title="Support the network">inside</Section></SettingsGroup>
    <Section id="b" title="Backup">backup body</Section>
  </CollapsedByDefault>);
  expect(screen.queryByText('inside')).toBeNull();
  expect(screen.queryByText('backup body')).toBeNull();
  const bar = screen.getByRole('button', { name: 'Network' });
  expect(bar.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(bar);
  expect(bar.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('inside')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Support the network' })).toBeTruthy();
});

test('outside Settings a section is an ordinary open panel', () => {
  render(<Section id="a" title="About demOS">about body</Section>);
  expect(screen.getByText('about body')).toBeTruthy();
});
