import { getClientIpHash } from '@/server/auth/member-auth-service';
import { guestVerifySchema, verifyGuestChallenge } from '@/server/guest/guest-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { assertOriginMatches } from '@/server/security/csrf';
import { attachSessionCookies } from '@/server/security/session';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    assertOriginMatches(request);
    const input = guestVerifySchema.parse(await request.json());
    const result = await verifyGuestChallenge({
      input,
      requestId,
      ipHash: getClientIpHash(request),
    });
    const res = jsonOk(
      { ok: true, guestId: result.guestId, publicNo: result.publicNo },
      200,
      requestId,
    );
    attachSessionCookies(res, result.session);
    return res;
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
