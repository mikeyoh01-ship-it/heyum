import { requireMemberSession } from '@/server/auth/guards';
import { listMemberConsultations } from '@/server/consultation/consultation-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    const member = await requireMemberSession(request, { skipCsrf: true });
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '20') || 20;
    const status = url.searchParams.get('status') ?? undefined;

    const result = await listMemberConsultations(member.memberId, { page, size, status });
    return jsonOk(result, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
