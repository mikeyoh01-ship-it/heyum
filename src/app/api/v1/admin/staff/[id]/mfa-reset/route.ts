import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { resetStaffMfa } from '@/server/consultation/admin-consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['SYSTEM_ADMIN']);
    const { id } = await context.params;
    const raw = await request.json().catch(() => ({}));
    const reason = typeof raw?.reason === 'string' ? raw.reason.slice(0, 200) : undefined;
    const result = await resetStaffMfa({
      adminCtx,
      targetStaffId: id,
      reason,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
