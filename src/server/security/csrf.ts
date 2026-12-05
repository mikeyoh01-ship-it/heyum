import { getEnv } from '@/server/config/env';
import { timingSafeEqualHex } from '@/server/security/crypto';
import type { ActiveSession } from '@/server/security/session';

export class CsrfError extends Error {
  constructor(message = 'CSRF verification failed') {
    super(message);
    this.name = 'CsrfError';
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function assertOriginMatches(request: Request): void {
  const origin = request.headers.get('origin');
  if (!origin) return;
  try {
    const allowedOrigin = new URL(getEnv().APP_ORIGIN).origin;
    const reqOrigin = new URL(origin).origin;
    if (reqOrigin !== allowedOrigin) {
      throw new CsrfError('Cross-origin request rejected');
    }
  } catch (err) {
    if (err instanceof CsrfError) throw err;
    throw new CsrfError('Malformed Origin header');
  }
}

export function assertCsrfValid(request: Request, session: ActiveSession): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  assertOriginMatches(request);

  const headerToken = request.headers.get('x-csrf-token')?.trim() ?? '';
  if (!headerToken || !timingSafeEqualHex(headerToken, session.csrfSecret)) {
    throw new CsrfError('Invalid or missing CSRF token');
  }
}
