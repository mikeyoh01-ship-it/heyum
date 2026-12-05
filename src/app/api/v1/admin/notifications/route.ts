import { requireAdminSession } from '@/server/auth/guards';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { listNotifications } from '@/server/notification/outbox-worker';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ['OPS_ADMIN', 'SYSTEM_ADMIN'], { skipCsrf: true });
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '20') || 20;
    const status = url.searchParams.get('status') ?? undefined;
    const result = await listNotifications({ status, page, size });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
