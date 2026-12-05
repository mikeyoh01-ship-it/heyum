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

export function assertCsrfValid(request: Request, session: ActiveSession): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  const origin = request.headers.get('origin');
  if (origin) {
    const allowedOrigin = new URL(getEnv().APP_ORIGIN).origin;
    const reqOrigin = new URL(origin).origin;
    if (reqOrigin !== allowedOrigin) {
      throw new CsrfError('Cross-origin request rejected');
    }
  }

  const headerToken = request.headers.get('x-csrf-token')?.trim() ?? '';
  if (!headerToken || !timingSafeEqualHex(headerToken, session.csrfSecret)) {
    throw new CsrfError('Invalid or missing CSRF token');
  }
}
