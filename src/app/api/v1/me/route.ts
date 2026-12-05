import { requireMemberSession } from '@/server/auth/guards';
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
