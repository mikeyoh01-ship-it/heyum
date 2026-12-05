import { requireAdminSession } from '@/server/auth/guards';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { listAdminMembers } from '@/server/member/admin-member-service';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ['OPS_ADMIN', 'SYSTEM_ADMIN'], { skipCsrf: true });
    const url = new URL(request.url);
    const status = url.searchParams.get('status') ?? undefined;
    const q = url.searchParams.get('q') ?? undefined;
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '20') || 20;
    const result = await listAdminMembers({ status, q, page, size });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
