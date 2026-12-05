import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { addContentRevision, addRevisionSchema } from '@/server/content/admin-cms-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['CONTENT_EDITOR']);
    const { id } = await context.params;
    const input = addRevisionSchema.parse(await request.json());
    const result = await addContentRevision({
      adminCtx,
      contentId: id,
      input,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
