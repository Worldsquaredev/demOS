import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Tour, ReplayToursButton, tourSeen } from './tour';

// Product tours (owner, 2026-12-21): start once, point at data-tour targets,
// Skip / Esc / Done mark them seen, and Help & tips can replay them.
beforeEach(() => { localStorage.clear(); jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

const start = () => act(() => { jest.advanceTimersByTime(800); });

it('starts the first time, steps through to Done, and does not start again', () => {
  const { unmount } = render(<><a data-tour="nav-home">Home</a><Tour id="home" /></>);
  start();
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText('Step 1 of 4')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Step 2 of 4')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(tourSeen('home')).toBe(true);
  unmount();
  render(<Tour id="home" />);
  start();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('Esc or Skip ends the tour; Show the tours again brings it back', () => {
  const first = render(<Tour id="groups" />);
  start();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(tourSeen('groups')).toBe(true);
  first.unmount();
  render(<ReplayToursButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Show the tours again' }));
  expect(tourSeen('groups')).toBe(false);
});

it('never starts while disabled (for example before unlocking)', () => {
  render(<Tour id="poll" enabled={false} />);
  start();
  expect(screen.queryByRole('dialog')).toBeNull();
});
