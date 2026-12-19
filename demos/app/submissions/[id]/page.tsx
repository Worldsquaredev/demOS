import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth-options';
import { Metadata } from 'next';

import { submissionStorage } from '@/lib/hybrid-storage-submission';
import { communitySubmissionStorage } from '@/lib/community-delivery-service';
import { CommunitySubmissionDetail } from '@/components/submissions/community-submission-detail';
import { SubmissionDetail } from '@/components/submissions/submission-detail';
import { SubmissionActivity } from '@/components/submissions/submission-activity';
import { SubmissionComments } from '@/components/submissions/submission-comments';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const submission = await submissionStorage.get(id);
  return {
    title: submission?.document?.title
      ? `${submission.document.title} | demOS`
      : 'Submission | demOS',
    description: 'View submission details',
  };
}

export default async function SubmissionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getServerSession(authOptions);

  if (!session) {
    return notFound();
  }

  // Community submissions live in their own collection (see
  // lib/community-submissions.ts); detail + membership checks happen in
  // the API. The legacy document flow below is unchanged.
  if (await communitySubmissionStorage.get(id)) {
    return <CommunitySubmissionDetail id={id} />;
  }

  const submission = await submissionStorage.get(id);

  // A missing record is a 404 — never render a fabricated submission.
  if (!submission) {
    return notFound();
  }

  const userId = session.user.id ?? session.user.email;
  const isRecipient = (submission.document?.metadata?.recipients ?? []).some((r: any) => {
    const key = typeof r === 'string' ? r : r?.email ?? r?.userId;
    return key === userId || (session.user.email && key === session.user.email);
  });
  if (submission.createdBy !== userId && !isRecipient) {
    return notFound();
  }

  return (
    <div className="container mx-auto py-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          {submission.document?.title ?? `Submission ${id}`}
        </h1>
        <p className="text-muted-foreground">
          View and manage this submission
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="md:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Submission Details</CardTitle>
            </CardHeader>
            <CardContent>
              <SubmissionDetail submission={submission} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Discussion</CardTitle>
            </CardHeader>
            <CardContent>
              <SubmissionComments
                submissionId={id}
              />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Activity</CardTitle>
            </CardHeader>
            <CardContent>
              <SubmissionActivity submissionId={id} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
