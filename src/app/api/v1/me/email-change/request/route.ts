import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  emailChangeRequestSchema,
  requestMemberEmailChange,
} from '@/server/consultation/member-profile-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request);
    const input = emailChangeRequestSchema.parse(await request.json());
    const result = await requestMemberEmailChange({
      memberId: member.memberId,
      currentPassword: input.currentPassword,
      newEmail: input.newEmail,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
