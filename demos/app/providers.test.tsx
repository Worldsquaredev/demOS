import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import { Providers } from './providers';

// Keep this test focused on the provider hierarchy: mock the child
// providers that perform network/storage work as pass-throughs.
jest.mock('next-auth/react', () => ({
  SessionProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('next-themes', () => ({
  ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('./contexts/PgpContext', () => ({
  PgpProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/contexts/submission-context', () => ({
  SubmissionProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('./components/providers/web3-provider', () => ({
  Web3Modal: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('./components/ui/toaster', () => ({
  Toaster: () => null,
}));
jest.mock('./components/community/invite-watcher', () => ({
  InviteWatcher: () => null,
}));

function QueryConsumer() {
  const { data, isLoading } = useQuery({
    queryKey: ['providers-smoke'],
    queryFn: async () => 'query-ok',
  });
  if (isLoading) return <div>loading</div>;
  return <div>{data}</div>;
}

describe('Providers', () => {
  it('provides a QueryClient so useQuery works for descendants', async () => {
    render(
      <Providers>
        <QueryConsumer />
      </Providers>
    );

    await waitFor(() => expect(screen.getByText('query-ok')).toBeTruthy());
  });
});
