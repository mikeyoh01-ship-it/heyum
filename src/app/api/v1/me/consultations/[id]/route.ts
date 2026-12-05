import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { getMemberConsultationDetail } from '@/server/consultation/consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request, { skipCsrf: true });
    const { id } = await context.params;
    const detail = await getMemberConsultationDetail(
      member.memberId,
      id,
      requestId,
      getClientIpHash(request),
    );
    return jsonOk(detail, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
