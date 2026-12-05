import { LOCALE_COOKIE_NAME, parseLocale } from '@/i18n/locale';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import {
  createGuestConsultation,
  createGuestConsultationSchema,
  requireGuestSession,
} from '@/server/guest/guest-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

function extractLocale(request: Request): 'ko' | 'en' {
  const cookieHeader = request.headers.get('cookie') ?? '';
  for (const part of cookieHeader.split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === LOCALE_COOKIE_NAME) return parseLocale(v);
  }
  return 'ko';
}

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const ipHash = getClientIpHash(request);
    const guestCtx = await requireGuestSession(request, { requestId, ipHash });
    const input = createGuestConsultationSchema.parse(await request.json());
    const idempotencyKey = request.headers.get('idempotency-key');

    const result = await createGuestConsultation({
      guestCtx,
      locale: extractLocale(request),
      input,
      idempotencyKey,
      requestId,
      ipHash,
    });
    return jsonOk(result, result.idempotentReplay ? 200 : 201, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
