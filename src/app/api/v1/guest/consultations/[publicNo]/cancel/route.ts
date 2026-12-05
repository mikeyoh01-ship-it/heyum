import { getClientIpHash } from '@/server/auth/member-auth-service';
import { requireGuestSession, transitionGuestConsultation } from '@/server/guest/guest-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(
  request: Request,
  context: { params: Promise<{ publicNo: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const { publicNo } = await context.params;
    const ipHash = getClientIpHash(request);
    const guestCtx = await requireGuestSession(request, {
      expectedPublicNo: publicNo,
      requestId,
      ipHash,
    });
    const raw = await request.json().catch(() => ({}));
    const reason = typeof raw?.reason === 'string' ? raw.reason.slice(0, 200) : undefined;

    const result = await transitionGuestConsultation({
      guestCtx,
      targetStatus: 'CANCELLED',
      reason,
      requestId,
      ipHash,
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
