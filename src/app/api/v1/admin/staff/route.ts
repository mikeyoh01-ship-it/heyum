import { requireAdminSession } from '@/server/auth/guards';
import { listAssignableStaff } from '@/server/consultation/admin-consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ['INTAKE_MANAGER', 'OPS_ADMIN', 'SYSTEM_ADMIN'], {
      skipCsrf: true,
    });
    const items = await listAssignableStaff();
    return jsonOk({ items }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
