import { submissionApi } from '@/lib/community-submission-api';
import { listInstitutions, saveInstitution } from '@/lib/community-delivery-service';
type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, { params }: Context) {
  return submissionApi(async userId => listInstitutions((await params).id, userId));
}
export async function POST(request: Request, { params }: Context) {
  return submissionApi(async userId => saveInstitution((await params).id, userId, await request.json()));
}
