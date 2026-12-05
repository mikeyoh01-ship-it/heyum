import { z } from 'zod';
import { LOCALE_COOKIE_NAME } from '@/i18n/locale';
import { getPool } from '@/server/db/client';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';
import { assertCsrfValid, assertOriginMatches } from '@/server/security/csrf';
import { getSessionFromRequest } from '@/server/security/session';

const localeBodySchema = z.object({
  locale: z.enum(['ko', 'en']),
});

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    assertOriginMatches(request);
    const session = await getSessionFromRequest(request);
    if (session) {
      assertCsrfValid(request, session);
    }

    const body = localeBodySchema.parse(await request.json());
    if (session?.subjectType === 'MEMBER' && session.memberId) {
      await getPool().query(
        `UPDATE member SET locale = $1, updated_at = NOW() WHERE member_id = $2`,
        [body.locale, session.memberId.toString()],
      );
    }
    const res = jsonOk({ locale: body.locale }, 200, requestId);
    res.cookies.set(LOCALE_COOKIE_NAME, body.locale, {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
    return res;
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
