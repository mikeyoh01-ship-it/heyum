import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  addMemberFollowUp,
  followUpMessageSchema,
} from '@/server/consultation/consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request);
    const { id } = await context.params;
    const input = followUpMessageSchema.parse(await request.json());
    const idempotencyKey = request.headers.get('idempotency-key');

    const result = await addMemberFollowUp({
      memberId: member.memberId,
      consultId: id,
      body: input.body,
      fileIds: input.fileIds,
      idempotencyKey,
      requestId,
      ipHash: getClientIpHash(request),
    });

    return jsonOk(result, result.idempotentReplay ? 200 : 201, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
