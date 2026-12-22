'use client';

import { useState } from 'react';
import { SessionProvider } from 'next-auth/react';
import { ThemeProvider } from 'next-themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PgpProvider } from './contexts/PgpContext';
import { SubmissionProvider } from '@/contexts/submission-context';
import { Session } from 'next-auth';
import { Web3Modal } from './components/providers/web3-provider';
import { Toaster } from './components/ui/toaster';
import { InviteWatcher } from './components/community/invite-watcher';

interface ProvidersProps {
  children: React.ReactNode;
  session?: Session | null;
}

export function Providers({ children, session }: ProvidersProps) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <Web3Modal>
      <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <PgpProvider>
            <SubmissionProvider>
              {children}
              <Toaster />
              <InviteWatcher />
            </SubmissionProvider>
          </PgpProvider>
        </ThemeProvider>
      </SessionProvider>
      </QueryClientProvider>
    </Web3Modal>
  );
}
