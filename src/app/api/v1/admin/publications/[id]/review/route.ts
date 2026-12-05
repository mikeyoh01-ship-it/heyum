import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import {
  pubVersionSchema,
  submitPublicationForReview,
} from '@/server/publication/publication-service';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['TAX_ACCOUNTANT', 'REVIEWER']);
    const { id } = await context.params;
    const input = pubVersionSchema.parse(await request.json());
    const result = await submitPublicationForReview({
      adminCtx,
      pubId: id,
      expectedVersion: input.version,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
