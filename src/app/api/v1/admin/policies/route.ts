import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { createAdminPolicy, createPolicySchema } from '@/server/content/admin-cms-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['OPS_ADMIN', 'SYSTEM_ADMIN']);
    const input = createPolicySchema.parse(await request.json());
    const result = await createAdminPolicy({
      adminCtx,
      input,
      requestId,
      ipHash: getClientIpHash(request),
    });
    return jsonOk(result, 201, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
