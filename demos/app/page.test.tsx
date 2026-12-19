import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import RootPage from './page';

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }));

const status = (body: unknown) => jest.fn(async () => ({ ok: true, json: async () => body }));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Root redirect', () => {
  it('sends a device with no account to Welcome', async () => {
    global.fetch = status({ hasAccount: false, unlocked: false }) as jest.Mock;
    render(<RootPage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/welcome'));
  });

  it('sends a locked account to the unlock page', async () => {
    global.fetch = status({ hasAccount: true, unlocked: false }) as jest.Mock;
    render(<RootPage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'));
  });

  it('sends an unlocked account Home', async () => {
    global.fetch = status({ hasAccount: true, unlocked: true }) as jest.Mock;
    render(<RootPage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
  });

  it('falls back to Welcome when the status check fails', async () => {
    global.fetch = jest.fn(async () => { throw new Error('down'); }) as jest.Mock;
    render(<RootPage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/welcome'));
  });

  it('shows a loading status while deciding', () => {
    global.fetch = jest.fn(() => new Promise(() => {})) as jest.Mock;
    render(<RootPage />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
