import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { BackgroundSection, RendezvousHostSection } from './settings-sections';

jest.mock('@tauri-apps/api/core', () => ({ invoke: jest.fn() }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ data: null }), signOut: jest.fn() }));
jest.mock('@/components/shell/theme-switcher', () => ({ ThemeSwitcher: () => null }));
jest.mock('@/components/guidance/guide-hint', () => ({ ResetTipsButton: () => null }));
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

test('hosting controls are hidden in an ordinary browser', () => {
  const { container } = render(<RendezvousHostSection />);
  expect(container).toBeEmptyDOMElement();
});

test('desktop hosting saves the switch and origin separately from live status', async () => {
  tauriWindow.__TAURI_INTERNALS__ = {};
  const settings = { enabled: false, port: 43280, bindHost: '127.0.0.1', publicOrigin: '', listener: null };
  const origin = 'https://josef.example.net:43281';
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => settings })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...settings, enabled: true }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...settings, enabled: true, publicOrigin: origin }) })
    .mockResolvedValueOnce({ status: 400 });
  const prior = global.fetch;
  global.fetch = fetchMock;
  try {
    render(<RendezvousHostSection />);
    const toggle = await screen.findByRole('switch', { name: 'Host a rendezvous node' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('Listener: not active. Saved address: 127.0.0.1:43280.')).toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    const input = screen.getByLabelText('Public HTTPS origin (optional)');
    const save = screen.getByRole('button', { name: 'Save origin' });
    fireEvent.change(input, { target: { value: origin } });
    fireEvent.click(save);
    await waitFor(() => expect(save).toBeDisabled());
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ enabled: true, publicOrigin: origin });
    fireEvent.change(input, { target: { value: 'invalid' } });
    fireEvent.click(save);
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter an HTTPS DNS origin');
    expect(toggle).toBeChecked();
  } finally {
    global.fetch = prior;
  }
});
