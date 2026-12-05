import { getClientIpHash, requestPasswordReset } from '@/server/auth/member-auth-service';
import { passwordResetRequestSchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const body = passwordResetRequestSchema.parse(await request.json());
    await requestPasswordReset({
      email: body.email,
      ipHash: getClientIpHash(request),
      requestId,
    });
    return jsonOk(
      { ok: true, message: '등록된 이메일인 경우 비밀번호 재설정 안내가 발송되었습니다.' },
      200,
      requestId,
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
