import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  getGuestConsultationDetail,
  requireGuestSession,
} from '@/server/guest/guest-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(
  request: Request,
  context: { params: Promise<{ publicNo: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const { publicNo } = await context.params;
    const guestCtx = await requireGuestSession(request, {
      skipCsrf: true,
      expectedPublicNo: publicNo,
      requestId,
      ipHash: getClientIpHash(request),
    });
    const detail = await getGuestConsultationDetail(guestCtx);
    return jsonOk(detail, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
