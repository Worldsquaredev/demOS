import { NextResponse } from 'next/server';
import { submissionApi } from '@/lib/community-submission-api';
import { getCommunitySubmission, SubmissionError } from '@/lib/community-delivery-service';

/** Separate from /export, which remains exclusively for legacy documents. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  let markdown = '';
  const result = await submissionApi(async userId => {
    const submission = await getCommunitySubmission((await params).id, userId);
    if (!['approved', 'submitted'].includes(submission.status)) throw new SubmissionError('Only approved packages can be downloaded', 409);
    const { fullText, results } = submission.content;
    markdown = `${fullText}\n\n## Results\n\n${results.outcome}\nOutcome date: ${results.outcomeDate ?? 'Not recorded'}\nBallots cast: ${results.ballotsCast}\nEligible: ${results.eligibleCount ?? 'Not recorded'}\nTurnout: ${results.turnoutPercent === null ? 'Not recorded' : `${results.turnoutPercent}%`}\n\n${results.options.map((o: any) => `- ${o.text}: ${o.count}`).join('\n')}\n`;
    return null;
  });
  if (result.status !== 200) return result;
  return new NextResponse(markdown, { headers: {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Content-Disposition': 'attachment; filename="community-submission.md"',
    'Cache-Control': 'private, no-store',
  } });
}
