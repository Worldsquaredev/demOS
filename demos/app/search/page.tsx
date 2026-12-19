import type { Metadata } from 'next';
import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { Callout } from '@/components/ds/callout';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'Search | demOS',
  description: 'Search is not available yet in demOS.',
};

export default function SearchPage() {
  return (
    <main id="main-content" className="page-shell space-y-5 py-8">
      <h1 className="font-display text-display-md font-bold">Search</h1>
      <Callout icon={SearchX} title="Not available yet" tone="warning">
        Search across proposals, polls, and members is planned but has not been built. Until it
        ships, you can browse each section directly.
      </Callout>
      <div className="flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <Link href="/proposals">Browse proposals</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/polls">Browse polls</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/communities">Browse communities</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/elections">Browse elections</Link>
        </Button>
      </div>
    </main>
  );
}
