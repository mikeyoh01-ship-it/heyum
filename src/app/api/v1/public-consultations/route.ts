import { parseLocale } from '@/i18n/locale';
import { listPublicConsultations } from '@/server/content/public-read-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    const url = new URL(request.url);
    const locale = parseLocale(url.searchParams.get('locale'));
    const size = Number(url.searchParams.get('size') ?? '20') || 20;
    const items = await listPublicConsultations(locale, size);
    return jsonOk({ items }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
