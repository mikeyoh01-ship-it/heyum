import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  confirmMemberEmailChange,
  emailChangeConfirmSchema,
} from '@/server/consultation/member-profile-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request);
    const input = emailChangeConfirmSchema.parse(await request.json());
    const result = await confirmMemberEmailChange({
      memberId: member.memberId,
      currentSessionId: member.session.sessionId,
      newEmail: input.newEmail,
      otpCode: input.otpCode,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
