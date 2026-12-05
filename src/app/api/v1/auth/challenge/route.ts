import { getClientIpHash, requestEmailChallenge } from '@/server/auth/member-auth-service';
import { challengeRequestSchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const body = challengeRequestSchema.parse(await request.json());
    const result = await requestEmailChallenge({
      purpose: body.purpose,
      email: body.email,
      ipHash: getClientIpHash(request),
      requestId,
    });
    return jsonOk({ ok: true, expiresAt: result.expiresAt }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
