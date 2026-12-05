import crypto from 'node:crypto';
import { NextResponse } from 'next/server';

export interface FieldError {
  field: string;
  code: string;
  message?: string;
}

export function createRequestId(req?: Request): string {
  const fromHeader = req?.headers.get('x-request-id')?.trim();
  if (fromHeader && fromHeader.length <= 64) {
    return fromHeader;
  }
  return crypto.randomUUID();
}

export function jsonOk<T>(data: T, status = 200, requestId?: string): NextResponse {
  const rid = requestId ?? crypto.randomUUID();
  const res = NextResponse.json(data, { status });
  res.headers.set('X-Request-Id', rid);
  return res;
}

export function jsonError(
  code: string,
  message: string,
  status: number,
  options?: { fieldErrors?: FieldError[]; requestId?: string; retryAfterSec?: number },
): NextResponse {
  const requestId = options?.requestId ?? crypto.randomUUID();
  const payload: {
    code: string;
    message: string;
    requestId: string;
    fieldErrors?: FieldError[];
  } = {
    code,
    message,
    requestId,
  };
  if (options?.fieldErrors && options.fieldErrors.length > 0) {
    payload.fieldErrors = options.fieldErrors;
  }
  const res = NextResponse.json(payload, { status });
  res.headers.set('X-Request-Id', requestId);
  if (options?.retryAfterSec && options.retryAfterSec > 0) {
    res.headers.set('Retry-After', String(options.retryAfterSec));
  }
  return res;
}
