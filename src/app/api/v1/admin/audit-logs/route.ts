import { requireAdminSession } from '@/server/auth/guards';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { listAuditLogs } from '@/server/notification/outbox-worker';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ['SYSTEM_ADMIN', 'OPS_ADMIN'], { skipCsrf: true });
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '30') || 30;
    const action = url.searchParams.get('action') ?? undefined;
    const result = url.searchParams.get('result') ?? undefined;
    const logs = await listAuditLogs({ action, result, page, size });
    return jsonOk(logs, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
