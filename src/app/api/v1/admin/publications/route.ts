import { requireAdminSession } from '@/server/auth/guards';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { listAdminPublications } from '@/server/publication/publication-service';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ['REVIEWER', 'TAX_ACCOUNTANT', 'OPS_ADMIN'], {
      skipCsrf: true,
    });
    const url = new URL(request.url);
    const status = url.searchParams.get('status') ?? undefined;
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '20') || 20;
    const result = await listAdminPublications({ status, page, size });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
