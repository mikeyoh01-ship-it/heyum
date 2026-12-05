import { requireAdminSession, type RoleCode } from '@/server/auth/guards';
import { getAdminDashboardSummary } from '@/server/consultation/admin-consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

const ALL_ADMIN_ROLES: RoleCode[] = [
  'INTAKE_MANAGER',
  'TAX_ACCOUNTANT',
  'REVIEWER',
  'CONTENT_EDITOR',
  'OPS_ADMIN',
  'SYSTEM_ADMIN',
];

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ALL_ADMIN_ROLES, { skipCsrf: true });
    const summary = await getAdminDashboardSummary();
    return jsonOk(summary, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
