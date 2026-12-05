import { getClientIpHash, startMemberLogin } from '@/server/auth/member-auth-service';
import { loginSchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const body = loginSchema.parse(await request.json());
    const result = await startMemberLogin({
      email: body.email,
      password: body.password,
      ipHash: getClientIpHash(request),
      requestId,
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
