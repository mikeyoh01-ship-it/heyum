import { writeAuditLog } from '@/server/audit/audit-service';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { assertCsrfValid } from '@/server/security/csrf';
import { clearSessionCookies, getSessionFromRequest, revokeSession } from '@/server/security/session';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const session = await getSessionFromRequest(request);
    if (session) {
      assertCsrfValid(request, session);
      await revokeSession(session.sessionId);
      await writeAuditLog({
        actorType: session.subjectType === 'MEMBER' ? 'MEMBER' : 'GUEST',
        actorId: session.memberId ?? session.guestId,
        action: 'AUTH_LOGOUT',
        targetType: 'SESSION',
        targetId: session.sessionId.toString(),
        result: 'SUCCESS',
        requestId,
        ipHash: getClientIpHash(request),
      });
    }
    const res = jsonOk({ ok: true }, 200, requestId);
    clearSessionCookies(res);
    return res;
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
