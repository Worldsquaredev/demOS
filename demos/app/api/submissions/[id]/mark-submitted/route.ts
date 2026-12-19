import { submissionApi } from '@/lib/community-submission-api';
import { markSubmissionSubmitted } from '@/lib/community-delivery-service';
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return submissionApi(async userId => markSubmissionSubmitted((await params).id, userId, (await request.json()).note));
}
