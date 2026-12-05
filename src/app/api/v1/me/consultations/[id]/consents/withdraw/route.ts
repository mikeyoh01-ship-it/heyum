import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  withdrawConsentSchema,
  withdrawMemberConsultationConsent,
} from '@/server/consultation/consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request);
    const { id } = await context.params;
    const input = withdrawConsentSchema.parse(await request.json());

    const result = await withdrawMemberConsultationConsent({
      memberId: member.memberId,
      locale: member.locale,
      consultId: id,
      purpose: input.purpose,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
