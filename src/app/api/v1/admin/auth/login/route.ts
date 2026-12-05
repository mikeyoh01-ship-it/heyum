import { startAdminLogin } from '@/server/auth/admin-auth-service';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { loginSchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { attachSessionCookies } from '@/server/security/session';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const body = loginSchema.parse(await request.json());
    const { authStage, session } = await startAdminLogin({
      email: body.email,
      password: body.password,
      ipHash: getClientIpHash(request),
      requestId,
    });
    const res = jsonOk({ authStage }, 200, requestId);
    attachSessionCookies(res, session);
    return res;
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
