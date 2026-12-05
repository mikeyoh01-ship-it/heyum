import { requireAdminSession } from '@/server/auth/guards';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { retryNotification } from '@/server/notification/outbox-worker';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ['OPS_ADMIN', 'SYSTEM_ADMIN']);
    const { id } = await context.params;
    const result = await retryNotification(id);
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
