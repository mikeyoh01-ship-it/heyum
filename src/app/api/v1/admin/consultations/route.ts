import { requireAdminSession } from '@/server/auth/guards';
import { listAdminConsultations } from '@/server/consultation/admin-consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(
      request,
      ['INTAKE_MANAGER', 'TAX_ACCOUNTANT', 'REVIEWER', 'OPS_ADMIN'],
      { skipCsrf: true },
    );
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '20') || 20;
    const status = url.searchParams.get('status') ?? undefined;
    const category = url.searchParams.get('category') ?? undefined;

    const result = await listAdminConsultations(adminCtx, { page, size, status, category });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
