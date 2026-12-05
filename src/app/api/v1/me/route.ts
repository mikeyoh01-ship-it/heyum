import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  updateMemberProfile,
  updateProfileSchema,
} from '@/server/consultation/member-profile-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request, { skipCsrf: true });
    return jsonOk(
      {
        member: {
          id: member.memberId.toString(),
          email: member.email,
          name: member.name,
          loginId: member.loginId,
          locale: member.locale,
        },
      },
      200,
      requestId,
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function PATCH(request: Request) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request);
    const input = updateProfileSchema.parse(await request.json());
    const result = await updateMemberProfile({
      memberId: member.memberId,
      currentSessionId: member.session.sessionId,
      input,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
