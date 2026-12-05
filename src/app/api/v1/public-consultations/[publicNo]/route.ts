import { parseLocale } from '@/i18n/locale';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonError, jsonOk } from '@/server/http/response';
import { getPublicConsultationByNo } from '@/server/publication/publication-service';

export async function GET(
  request: Request,
  context: { params: Promise<{ publicNo: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const { publicNo } = await context.params;
    const url = new URL(request.url);
    const locale = parseLocale(url.searchParams.get('locale'));
    const consultation = await getPublicConsultationByNo(publicNo, locale);
    if (!consultation) {
      return jsonError('PUBLIC_CONSULTATION_NOT_FOUND', '공개 상담을 찾을 수 없습니다.', 404, {
        requestId,
      });
    }
    return jsonOk({ consultation }, 200, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
