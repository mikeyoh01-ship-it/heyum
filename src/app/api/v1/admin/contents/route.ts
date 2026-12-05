import { requireAdminSession } from '@/server/auth/guards';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  createAdminContent,
  createContentSchema,
  listAdminContents,
} from '@/server/content/admin-cms-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    await requireAdminSession(request, ['CONTENT_EDITOR', 'REVIEWER', 'OPS_ADMIN'], {
      skipCsrf: true,
    });
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind') ?? undefined;
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '30') || 30;
    const result = await listAdminContents({ kind, page, size });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const adminCtx = await requireAdminSession(request, ['CONTENT_EDITOR']);
    const input = createContentSchema.parse(await request.json());
    const result = await createAdminContent({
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
