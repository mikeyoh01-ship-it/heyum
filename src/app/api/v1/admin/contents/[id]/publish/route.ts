import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  publishContentRevision,
  publishContentSchema,
} from '@/server/content/admin-cms-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['REVIEWER']);
    const { id } = await context.params;
    const input = publishContentSchema.parse(await request.json());
    const result = await publishContentRevision({
      adminCtx,
      contentId: id,
      locale: input.locale,
      revisionId: input.revisionId,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
