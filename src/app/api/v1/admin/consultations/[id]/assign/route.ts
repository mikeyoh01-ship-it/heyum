import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  assignConsultation,
  assignConsultationSchema,
} from '@/server/consultation/admin-consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['INTAKE_MANAGER', 'OPS_ADMIN']);
    const { id } = await context.params;
    const input = assignConsultationSchema.parse(await request.json());
    const result = await assignConsultation({
      adminCtx,
      consultId: id,
      targetStaffId: input.staffId,
      expectedVersion: input.version,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
