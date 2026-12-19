import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Your profile — demOS',
};

// Segment layout only: the root layout owns <html> and <body>.
export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
