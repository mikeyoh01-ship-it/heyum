import { verifyAdminMfa } from '@/server/auth/admin-auth-service';
import { requirePendingOrActiveAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { mfaVerifySchema } from '@/server/auth/schemas';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const ctx = await requirePendingOrActiveAdminSession(request);
    const body = mfaVerifySchema.parse(await request.json());
    await verifyAdminMfa({
      sessionId: ctx.session.sessionId,
      staffId: ctx.staffId,
      memberId: ctx.memberId,
      code: body.code,
      ipHash: getClientIpHash(request),
      requestId,
    });
    return jsonOk({ ok: true, authStage: 'ACTIVE' }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
