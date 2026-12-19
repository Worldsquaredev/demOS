import { submissionApi } from '@/lib/community-submission-api';
import { saveInstitution, removeInstitution } from '@/lib/community-delivery-service';
type Context = { params: Promise<{ id: string; instId: string }> };
export async function PATCH(request: Request, { params }: Context) {
  return submissionApi(async userId => {
    const { id, instId } = await params;
    return saveInstitution(id, userId, await request.json(), instId);
  });
}
export async function DELETE(_request: Request, { params }: Context) {
  return submissionApi(async userId => {
    const { id, instId } = await params;
    return removeInstitution(id, userId, instId);
  });
}
