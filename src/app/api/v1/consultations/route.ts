import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  createMemberConsultation,
  createMemberConsultationSchema,
} from '@/server/consultation/consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request);
    const input = createMemberConsultationSchema.parse(await request.json());
    const idempotencyKey = request.headers.get('idempotency-key');

    const result = await createMemberConsultation({
      memberId: member.memberId,
      locale: member.locale,
      input,
      idempotencyKey,
      requestId,
      ipHash: getClientIpHash(request),
    });

    return jsonOk(result, result.idempotentReplay ? 200 : 201, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
