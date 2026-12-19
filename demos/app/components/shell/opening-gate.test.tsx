import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OpeningGate } from './opening-gate';
import { CharterGate } from './charter-gate';
import WelcomePage from '@/welcome/page';
import { CHARTER_SECTIONS, CHARTER_VERSION } from '@/lib/charter';
import { acknowledgeCharter, hasCharterAck, hasBackupSkipAck, SETUP_LANDING } from '@/lib/ui/local-prefs';

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({ usePathname: () => '/communities/global', useRouter: () => ({ replace: mockReplace, push: jest.fn() }) }));
jest.mock('next-auth/react', () => ({ signIn: jest.fn(async () => ({})) }));
jest.mock('@/components/settings/device-sections', () => ({ BackupSection: ({ onSaved }: { onSaved: () => void }) => <button onClick={onSaved}>Download fixture backup</button> }));
const accept = 'I have read and acknowledge the demOS Charter';
const skip = 'I understand the risk — skip';
let saved: string | undefined;
beforeEach(() => {
  localStorage.clear(); jest.clearAllMocks(); saved = undefined;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ hasAccount: true, unlocked: true, backupSavedAt: saved }) })) as jest.Mock;
});

const nextToEnd = async () => {
  await screen.findByRole('button', { name: 'Next' });
  for (let i = 0; i < CHARTER_SECTIONS.length - 1; i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  }
};

it('blocks product content until the explicit action on the last Charter page', async () => {
  render(<OpeningGate><p>Global product content</p></OpeningGate>);
  await screen.findByRole('heading', { name: 'Preamble' });
  expect(hasCharterAck()).toBe(false);
  expect(screen.queryByText('Global product content')).toBeNull();
  await nextToEnd();
  fireEvent.click(screen.getByRole('button', { name: accept }));
  expect(hasCharterAck()).toBe(true);
  expect(JSON.parse(localStorage.getItem('demos.charterAck')!)).toEqual({ version: CHARTER_VERSION, at: expect.any(String) });
  expect(screen.queryByText('Global product content')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: skip }));
  expect(screen.getByText('Global product content')).toBeInTheDocument();
  expect(screen.getByLabelText('Backup reminder')).toBeInTheDocument();
});

it('re-prompts for a new version and persists across remounts only after acknowledging', async () => {
  acknowledgeCharter();
  expect(hasCharterAck()).toBe(true);
  expect(hasCharterAck('next-version')).toBe(false);
  localStorage.setItem('demos.charterAck', JSON.stringify({ version: 'old', at: 'then' }));
  const done = jest.fn();
  const view = render(<CharterGate onDone={done} />);
  expect(hasCharterAck()).toBe(false);
  expect(done).not.toHaveBeenCalled();
  await nextToEnd();
  fireEvent.click(screen.getByRole('button', { name: accept }));
  view.unmount();
  expect(hasCharterAck()).toBe(true);
  expect(done).toHaveBeenCalledTimes(1);
});

it('an existing account with a 1.1 acknowledgment sees the Charter gate again', async () => {
  localStorage.setItem('demos.charterAck', JSON.stringify({ version: '1.1', at: new Date().toISOString() }));
  render(<OpeningGate><p>Global product content</p></OpeningGate>);
  await screen.findByRole('button', { name: 'Next' });
  expect(screen.getByText(`Section 1 of ${CHARTER_SECTIONS.length}`)).toBeInTheDocument();
  expect(screen.queryByText('Global product content')).toBeNull();
});

it('paginates one section per page; the acknowledge button exists only on the last', async () => {
  const done = jest.fn();
  render(<CharterGate onDone={done} />);
  expect(screen.getByText(`Section 1 of ${CHARTER_SECTIONS.length}`)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Preamble' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: accept })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText(`Section 2 of ${CHARTER_SECTIONS.length}`)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByText(`Section 1 of ${CHARTER_SECTIONS.length}`)).toBeInTheDocument();
  for (let i = 0; i < CHARTER_SECTIONS.length - 1; i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  }
  expect(screen.getByText(`Section ${CHARTER_SECTIONS.length} of ${CHARTER_SECTIONS.length}`)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: CHARTER_SECTIONS[CHARTER_SECTIONS.length - 1].title })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: accept }));
  expect(done).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem('demos.charterAck')!)).toEqual({ version: '1.2', at: expect.any(String) });
});

it('skip acknowledgment permanently suppresses the block but not the card', async () => {
  acknowledgeCharter();
  const view = render(<OpeningGate><p>Global content</p></OpeningGate>);
  fireEvent.click(await screen.findByRole('button', { name: skip }));
  expect(hasBackupSkipAck()).toBe(true);
  view.unmount();
  render(<OpeningGate><p>Global content</p></OpeningGate>);
  await screen.findByText('Global content');
  expect(screen.queryByRole('button', { name: skip })).toBeNull();
  expect(screen.getByLabelText('Backup reminder')).toBeInTheDocument();
});

it('a saved backup suppresses both blocking prompt and persistent card', async () => {
  acknowledgeCharter(); saved = '2026-11-13';
  render(<OpeningGate><p>Global content</p></OpeningGate>);
  await screen.findByText('Global content');
  expect(screen.queryByRole('button', { name: skip })).toBeNull();
  expect(screen.queryByLabelText('Backup reminder')).toBeNull();
});

it('saving from the blocker releases it without recording a skip', async () => {
  acknowledgeCharter();
  render(<OpeningGate><p>Global content</p></OpeningGate>);
  fireEvent.click(await screen.findByRole('button', { name: 'Save your backup' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download fixture backup' }));
  expect(screen.getByText('Global content')).toBeInTheDocument();
  expect(hasBackupSkipAck()).toBe(false);
  expect(screen.queryByLabelText('Backup reminder')).toBeNull();
});

it('the explainer is first, with no account fields or acknowledgment written', async () => {
  (fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ hasAccount: false }) });
  render(<WelcomePage />);
  expect(screen.getByText(/demOS keeps your account on your devices, not on a server/)).toBeInTheDocument();
  expect(screen.queryByLabelText('Nickname')).toBeNull();
  expect(hasCharterAck()).toBe(false);
});

it.each(['create', 'restore'])('%s completion must pass through Charter before backup', async (path) => {
  (fetch as jest.Mock).mockImplementation(async () => ({ ok: true, json: async () => ({ hasAccount: false }) }));
  render(<WelcomePage />);
  fireEvent.click(screen.getByRole('button', { name: path === 'create' ? /Create account/ : /Restore account/ }));
  if (path === 'create') {
    fireEvent.change(screen.getByLabelText('Nickname'), { target: { value: 'Member' } });
    fireEvent.change(screen.getByLabelText('PIN (at least 6 characters)'), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText('Confirm PIN'), { target: { value: '123456' } });
  }
  const form = screen.getByRole('button', { name: path === 'create' ? 'Create account' : 'Restore account' }).closest('form')!;
  fireEvent.submit(form);
  await screen.findByRole('button', { name: 'Next' });
  expect(hasCharterAck()).toBe(false);
  expect(screen.queryByText('Download backup file')).toBeNull();
  await nextToEnd();
  fireEvent.click(screen.getByRole('button', { name: accept }));
  expect(screen.getByRole('button', { name: 'Download backup file' })).toBeInTheDocument();
});

it('onboarding backup signs in before exporting and shows where the file was saved', async () => {
  const { signIn } = jest.requireMock('next-auth/react');
  const order: string[] = [];
  (signIn as jest.Mock).mockImplementation(async () => { order.push('signIn'); return {}; });
  (fetch as jest.Mock).mockImplementation(async (url: string) => {
    if (url === '/api/device/backup') {
      order.push('backup');
      return { ok: true, json: async () => ({ fileName: 'demos-backup.json', fileText: '{}', savedTo: 'C:\Users\m\Documents\demOS\demos-backup.json' }) };
    }
    return { ok: true, json: async () => ({ hasAccount: false }) };
  });
  Object.assign(URL, { createObjectURL: jest.fn(() => 'blob:x'), revokeObjectURL: jest.fn() });
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  acknowledgeCharter();
  render(<WelcomePage />);
  fireEvent.click(screen.getByRole('button', { name: /Create account/ }));
  fireEvent.change(screen.getByLabelText('Nickname'), { target: { value: 'Member' } });
  fireEvent.change(screen.getByLabelText('PIN (at least 6 characters)'), { target: { value: '123456' } });
  fireEvent.change(screen.getByLabelText('Confirm PIN'), { target: { value: '123456' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Create account' }).closest('form')!);
  await screen.findByRole('button', { name: 'Download backup file' });
  fireEvent.change(screen.getByLabelText('Backup passphrase (at least 12 characters)'), { target: { value: 'a long backup passphrase' } });
  fireEvent.change(screen.getByLabelText('Confirm passphrase'), { target: { value: 'a long backup passphrase' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Download backup file' }).closest('form')!);
  expect(await screen.findByText('C:\Users\m\Documents\demOS\demos-backup.json')).toBeInTheDocument();
  expect(order).toEqual(['signIn', 'backup']);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  expect(click).toHaveBeenCalled();
  click.mockRestore();
});

it('existing unlocked accounts leave welcome for Home', async () => {
  render(<WelcomePage />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
  expect(SETUP_LANDING).toBe('/dashboard');
});
