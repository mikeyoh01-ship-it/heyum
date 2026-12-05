import { parseLocale } from '@/i18n/locale';
import { getPublicCase } from '@/server/content/public-read-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonError, jsonOk } from '@/server/http/response';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const { id } = await context.params;
    const url = new URL(request.url);
    const locale = parseLocale(url.searchParams.get('locale'));
    const item = await getPublicCase(id, locale);
    if (!item) {
      return jsonError('NOT_FOUND', '요청한 상담사례를 찾을 수 없습니다.', 404, { requestId });
    }
    return jsonOk({ item }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
