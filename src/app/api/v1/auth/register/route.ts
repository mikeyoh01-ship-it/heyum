import { getClientIpHash, registerMember } from '@/server/auth/member-auth-service';
import { registerSchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { attachSessionCookies } from '@/server/security/session';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const body = registerSchema.parse(await request.json());
    const { member, session } = await registerMember({
      name: body.name,
      loginId: body.loginId,
      email: body.email,
      birthDate: body.birthDate,
      mobile: body.mobile,
      password: body.password,
      otpCode: body.otpCode,
      locale: body.locale,
      ipHash: getClientIpHash(request),
      requestId,
    });
    const res = jsonOk({ member }, 201, requestId);
    attachSessionCookies(res, session);
    return res;
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
