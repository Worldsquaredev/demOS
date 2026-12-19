import { PollProvider } from '@/contexts/PollContext';

export default function PollsLayout({ children }: { children: React.ReactNode }) {
  return <PollProvider>{children}</PollProvider>;
}
