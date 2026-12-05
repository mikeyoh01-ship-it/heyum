import { completeMemberLoginOtp, getClientIpHash } from '@/server/auth/member-auth-service';
import { verifyLoginOtpSchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { attachSessionCookies } from '@/server/security/session';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const body = verifyLoginOtpSchema.parse(await request.json());
    const { member, session } = await completeMemberLoginOtp({
      email: body.email,
      code: body.code,
      ipHash: getClientIpHash(request),
      requestId,
    });
    const res = jsonOk({ member }, 200, requestId);
    attachSessionCookies(res, session);
    return res;
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
