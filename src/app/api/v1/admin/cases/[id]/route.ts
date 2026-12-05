import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { updateAdminCase, updateAdminCaseSchema } from '@/server/cases/admin-case-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['TAX_ACCOUNTANT', 'CONTENT_EDITOR']);
    const { id } = await context.params;
    const input = updateAdminCaseSchema.parse(await request.json());
    const result = await updateAdminCase({
      adminCtx,
      caseId: id,
      input,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
