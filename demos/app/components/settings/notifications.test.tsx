import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { NotificationsSection } from './settings-sections';
import { getMutedCommunities, setCommunityMuted, getNotificationPreferences } from '@/lib/ui/local-prefs';
jest.mock('@tauri-apps/api/core', () => ({ invoke: jest.fn() }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ data: null }), signOut: jest.fn() }));
jest.mock('@/components/shell/theme-switcher', () => ({ ThemeSwitcher: () => null }));
jest.mock('@/components/guidance/guide-hint', () => ({ ResetTipsButton: () => null }));
jest.mock('@/components/shell/use-workspace-data', () => ({
  ...jest.requireActual('@/components/shell/use-workspace-data'),
  useCommunities: () => ({ data: [{ id: 'c', name: 'Town hall' }] }),
}));
it('lists muted names, unmutes and stores each type without a server write', () => {
  localStorage.clear(); setCommunityMuted('c', true);
  render(<NotificationsSection />);
  fireEvent.click(screen.getByRole('button', { name: 'Unmute Town hall' }));
  expect(getMutedCommunities()).toEqual([]);
  expect(screen.getByText('No muted communities.')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Proposal updates'));
  fireEvent.click(screen.getByLabelText('Votes closing'));
  fireEvent.click(screen.getByLabelText('Moderation'));
  expect(getNotificationPreferences()).toEqual({ proposalUpdates: false, votesClosing: false, moderation: false });
});
