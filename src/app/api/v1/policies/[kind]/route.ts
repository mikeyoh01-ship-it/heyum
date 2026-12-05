import { parseLocale } from '@/i18n/locale';
import { getActivePolicy } from '@/server/content/public-read-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonError, jsonOk } from '@/server/http/response';

export async function GET(
  request: Request,
  context: { params: Promise<{ kind: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const { kind } = await context.params;
    const url = new URL(request.url);
    const locale = parseLocale(url.searchParams.get('locale'));
    const policy = await getActivePolicy(kind, locale);
    if (!policy) {
      return jsonError('NOT_FOUND', '요청한 약관을 찾을 수 없습니다.', 404, { requestId });
    }
    return jsonOk({ policy }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
