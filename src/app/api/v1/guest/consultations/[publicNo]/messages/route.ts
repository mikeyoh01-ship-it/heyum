import { getClientIpHash } from '@/server/auth/member-auth-service';
import { followUpMessageSchema } from '@/server/consultation/consultation-service';
import { addGuestFollowUp, requireGuestSession } from '@/server/guest/guest-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(
  request: Request,
  context: { params: Promise<{ publicNo: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const { publicNo } = await context.params;
    const guestCtx = await requireGuestSession(request, {
      expectedPublicNo: publicNo,
      requestId,
      ipHash: getClientIpHash(request),
    });
    const input = followUpMessageSchema.parse(await request.json());
    const idempotencyKey = request.headers.get('idempotency-key');

    const result = await addGuestFollowUp({
      guestCtx,
      body: input.body,
      fileIds: input.fileIds,
      idempotencyKey,
    });
    return jsonOk(result, result.idempotentReplay ? 200 : 201, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
