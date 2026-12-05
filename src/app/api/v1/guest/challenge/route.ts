import { getClientIpHash } from '@/server/auth/member-auth-service';
import { guestChallengeSchema, requestGuestChallenge } from '@/server/guest/guest-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { assertOriginMatches } from '@/server/security/csrf';
import { globalRateLimiter } from '@/server/security/rate-limit';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    assertOriginMatches(request);
    const ipHash = getClientIpHash(request);
    const rl = globalRateLimiter.checkAndConsume(`guest-challenge:${ipHash}`, 10, 60_000);
    if (!rl.allowed) {
      return jsonOk(
        { code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
        429,
        requestId,
      );
    }
    const input = guestChallengeSchema.parse(await request.json());
    const result = await requestGuestChallenge({ input, requestId, ipHash });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
