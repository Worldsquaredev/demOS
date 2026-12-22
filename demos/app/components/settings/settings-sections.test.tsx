import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { BackgroundSection } from './settings-sections';

jest.mock('@tauri-apps/api/core', () => ({ invoke: jest.fn() }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ data: null }), signOut: jest.fn() }));
jest.mock('@/components/shell/theme-switcher', () => ({ ThemeSwitcher: () => null }));
const call = invoke as jest.Mock;
const tauriWindow = window as unknown as Record<string, unknown>;
beforeEach(() => { call.mockReset(); delete tauriWindow.__TAURI_INTERNALS__; });
afterEach(() => { delete tauriWindow.__TAURI_INTERNALS__; });

test('ordinary browsers have no background controls or native calls', () => {
  const { container } = render(<BackgroundSection />);
  expect(container.textContent).toBe('');
  expect(call).not.toHaveBeenCalled();
});

test('Tauri loads preferences and saves both values', async () => {
  tauriWindow.__TAURI_INTERNALS__ = {};
  call.mockResolvedValueOnce({ runInBackground: true, startAtSignIn: true }).mockResolvedValueOnce(undefined);
  render(<BackgroundSection />);
  const close = await screen.findByLabelText('Keep demOS running when you close the window');
  expect((close as HTMLInputElement).checked).toBe(true);
  fireEvent.click(close);
  await waitFor(() => expect(call).toHaveBeenCalledWith('set_desktop_settings', { runInBackground: false, startAtSignIn: true }));
  await waitFor(() => expect((close as HTMLInputElement).checked).toBe(false));
});

test('failed native saves leave the previous preference visible', async () => {
  tauriWindow.__TAURI_INTERNALS__ = {};
  call.mockResolvedValueOnce({ runInBackground: true, startAtSignIn: true }).mockRejectedValueOnce(new Error('disk full'));
  render(<BackgroundSection />);
  const close = await screen.findByLabelText('Keep demOS running when you close the window');
  fireEvent.click(close);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save background settings. Please try again.');
  expect((close as HTMLInputElement).checked).toBe(true);
});
