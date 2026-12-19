import React from 'react';
import { render, screen } from '@testing-library/react';
import SourcePage from './page';
import { AboutSection } from '../components/settings/settings-sections';
import { COPYRIGHT_LINE, SOURCE_REPOSITORY } from '../../lib/core/source';

jest.mock('../desktop/app-version.cjs', () => ({ currentVersion: () => '0.1.7' }));
jest.mock('@tauri-apps/api/core', () => ({ invoke: jest.fn() }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ data: null }), signOut: jest.fn() }));
jest.mock('@/components/shell/theme-switcher', () => ({ ThemeSwitcher: () => null }));
jest.mock('@/components/guidance/guide-hint', () => ({ ResetTipsButton: () => null }));

test('/source names the license, the warranty disclaimer and this version\'s exact source', () => {
  render(<SourcePage />);
  expect(screen.getByText('demOS 0.1.7')).toBeTruthy();
  expect(screen.getByText(COPYRIGHT_LINE)).toBeTruthy();
  const link = screen.getByRole('link', { name: `${SOURCE_REPOSITORY}/tree/v0.1.7` });
  expect(link.getAttribute('href')).toBe(`${SOURCE_REPOSITORY}/tree/v0.1.7`);
  expect(document.body.textContent).toMatch(/WITHOUT ANY WARRANTY/);
  expect(screen.getByRole('link', { name: 'NOTICE.txt' }).getAttribute('href')).toBe('/NOTICE.txt');
});

test('Settings → About shows the legal notice and links to the source', () => {
  render(<AboutSection />);
  expect(screen.getByText(COPYRIGHT_LINE)).toBeTruthy();
  expect(document.body.textContent).toMatch(/no warranty/);
  expect(screen.getByRole('link', { name: 'License and source code' }).getAttribute('href')).toBe('/source');
});
