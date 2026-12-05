import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { getAdminConsultationDetail } from '@/server/consultation/admin-consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(
      request,
      ['INTAKE_MANAGER', 'TAX_ACCOUNTANT', 'REVIEWER', 'OPS_ADMIN'],
      { skipCsrf: true },
    );
    const { id } = await context.params;
    const detail = await getAdminConsultationDetail({
      adminCtx,
      consultId: id,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(detail, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
