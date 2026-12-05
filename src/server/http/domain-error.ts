import type { FieldError } from '@/server/http/response';

export class DomainError extends Error {
  status: number;
  code: string;
  fieldErrors?: FieldError[];
  retryAfterSec?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { fieldErrors?: FieldError[]; retryAfterSec?: number },
  ) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
    this.code = code;
    this.fieldErrors = options?.fieldErrors;
    this.retryAfterSec = options?.retryAfterSec;
  }
}
