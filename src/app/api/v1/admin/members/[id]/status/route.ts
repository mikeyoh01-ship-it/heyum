import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import {
  updateAdminMemberStatus,
  updateMemberStatusSchema,
} from '@/server/member/admin-member-service';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['OPS_ADMIN', 'SYSTEM_ADMIN']);
    const { id } = await context.params;
    const input = updateMemberStatusSchema.parse(await request.json());
    const result = await updateAdminMemberStatus({
      adminCtx,
      targetMemberId: id,
      status: input.status,
      reason: input.reason,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
