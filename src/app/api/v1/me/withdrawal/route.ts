import { requireMemberSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  memberWithdrawalSchema,
  withdrawMemberAccount,
} from '@/server/consultation/member-profile-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { clearSessionCookies } from '@/server/security/session';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request);
    const input = memberWithdrawalSchema.parse(await request.json());
    const result = await withdrawMemberAccount({
      memberId: member.memberId,
      currentPassword: input.currentPassword,
      confirmCancelActive: input.confirmCancelActive,
      requestId,
      ipHash: getClientIpHash(request),
    });
    const res = jsonOk(result, 200, requestId);
    clearSessionCookies(res);
    return res;
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
