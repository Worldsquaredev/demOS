import type { Metadata } from 'next';
import Link from 'next/link';
import { Code } from 'lucide-react';
import { Callout } from '@/components/ds/callout';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'API | demOS',
  description: 'Public API status for demOS.',
};

export default function ApiDocumentationPage() {
  return (
    <main id="main-content" className="page-shell space-y-5 py-8">
      <h1 className="font-display text-display-md font-bold">Developer API</h1>
      <Callout icon={Code} title="No public API yet" tone="warning">
        demOS does not currently offer a documented public API. An earlier version of this page
        described endpoints and tokens that were never implemented; it has been replaced so it no
        longer misleads.
      </Callout>
      <p className="text-muted-foreground max-w-2xl">
        If a public API is added in the future, it will be documented here with the endpoints that
        actually exist.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <Link href="/charter">The Charter</Link>
        </Button>
      </div>
    </main>
  );
}
