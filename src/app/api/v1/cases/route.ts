import { parseLocale } from '@/i18n/locale';
import { listPublicCases } from '@/server/content/public-read-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function GET(request: Request) {
  const requestId = createRequestId(request);
  try {
    const url = new URL(request.url);
    const locale = parseLocale(url.searchParams.get('locale'));
    const category = url.searchParams.get('category') ?? undefined;
    const q = url.searchParams.get('q') ?? undefined;
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const size = Number(url.searchParams.get('size') ?? '20') || 20;
    const data = await listPublicCases({ locale, category, q, page, size });
    return jsonOk(data, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
