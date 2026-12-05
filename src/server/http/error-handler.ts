import type { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AuthGuardError } from '@/server/auth/guards';
import { AuthServiceError } from '@/server/auth/member-auth-service';
import { DomainError } from '@/server/http/domain-error';
import { jsonError } from '@/server/http/response';
import { CsrfError } from '@/server/security/csrf';
import { OtpError } from '@/server/security/otp';

export function handleApiError(err: unknown, requestId: string): NextResponse {
  if (err instanceof ZodError) {
    const fieldErrors = err.issues.map((i) => ({
      field: i.path.join('.') || 'body',
      code: i.code.toUpperCase(),
      message: i.message,
    }));
    return jsonError('VALIDATION_FAILED', '입력 내용을 확인해 주세요.', 400, {
      fieldErrors,
      requestId,
    });
  }

  if (err instanceof AuthGuardError) {
    return jsonError(err.code, err.message, err.status, { requestId });
  }

  if (err instanceof AuthServiceError) {
    return jsonError(err.code, err.message, err.status, {
      requestId,
      retryAfterSec: err.retryAfterSec,
    });
  }

  if (err instanceof DomainError) {
    return jsonError(err.code, err.message, err.status, {
      requestId,
      fieldErrors: err.fieldErrors,
      retryAfterSec: err.retryAfterSec,
    });
  }

  if (err instanceof OtpError) {
    const status = err.code === 'OTP_COOLDOWN' ? 429 : 400;
    return jsonError(err.code, err.message, status, {
      requestId,
      retryAfterSec: err.retryAfterSec,
    });
  }

  if (err instanceof CsrfError) {
    return jsonError('CSRF_INVALID', '보안 토큰 검증에 실패했습니다.', 403, { requestId });
  }

  const pgCode = (err as { code?: string } | null)?.code;
  if (pgCode === '23505') {
    return jsonError('DUPLICATE_ACCOUNT', '이미 사용 중인 정보입니다.', 409, { requestId });
  }

  console.error('[heyum-api-error]', {
    requestId,
    name: err instanceof Error ? err.name : 'UnknownError',
  });
  return jsonError('INTERNAL_ERROR', '요청 처리 중 오류가 발생했습니다.', 500, { requestId });
}
