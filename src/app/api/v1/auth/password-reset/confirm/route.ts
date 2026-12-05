import { confirmPasswordReset, getClientIpHash } from '@/server/auth/member-auth-service';
import { passwordResetConfirmSchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const body = passwordResetConfirmSchema.parse(await request.json());
    await confirmPasswordReset({
      token: body.token,
      newPassword: body.newPassword,
      ipHash: getClientIpHash(request),
      requestId,
    });
    return jsonOk({ ok: true }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
