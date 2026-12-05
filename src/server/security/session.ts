import type { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getEnv } from '@/server/config/env';
import { getPool } from '@/server/db/client';
import { randomTokenHex, sha256Hex } from '@/server/security/crypto';

export const SESSION_COOKIE_NAME = 'heyum_session';
export const CSRF_COOKIE_NAME = 'heyum_csrf';

export type SessionSubjectType = 'MEMBER' | 'GUEST';
export type SessionAuthStage = 'ACTIVE' | 'PENDING_MFA_SETUP' | 'PENDING_MFA_VERIFY';

export interface ActiveSession {
  sessionId: bigint;
  subjectType: SessionSubjectType;
  memberId: bigint | null;
  guestId: bigint | null;
  scopeConsultId: bigint | null;
  authStage: SessionAuthStage;
  mfaVerifiedAt: Date | null;
  csrfSecret: string;
  expiresAt: Date;
}

const DEFAULT_MEMBER_TTL_MS = 12 * 60 * 60 * 1000;
const DEFAULT_GUEST_TTL_MS = 2 * 60 * 60 * 1000;

export async function createSession(params: {
  subjectType: SessionSubjectType;
  memberId?: bigint | null;
  guestId?: bigint | null;
  scopeConsultId?: bigint | null;
  authStage?: SessionAuthStage;
  mfaVerifiedAt?: Date | null;
  ttlMs?: number;
}): Promise<{ rawToken: string; csrfToken: string; sessionId: bigint; expiresAt: Date }> {
  const rawToken = randomTokenHex(32);
  const tokenHash = sha256Hex(rawToken);
  const csrfSecret = randomTokenHex(32);
  const ttlMs =
    params.ttlMs ??
    (params.subjectType === 'MEMBER' ? DEFAULT_MEMBER_TTL_MS : DEFAULT_GUEST_TTL_MS);
  const expiresAt = new Date(Date.now() + ttlMs);

  const res = await getPool().query<{ session_id: string }>(
    `INSERT INTO user_session (
       token_hash, subject_type, member_id, guest_id, scope_consult_id,
       auth_stage, mfa_verified_at, csrf_secret, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING session_id`,
    [
      tokenHash,
      params.subjectType,
      params.memberId != null ? params.memberId.toString() : null,
      params.guestId != null ? params.guestId.toString() : null,
      params.scopeConsultId != null ? params.scopeConsultId.toString() : null,
      params.authStage ?? 'ACTIVE',
      params.mfaVerifiedAt ? params.mfaVerifiedAt.toISOString() : null,
      csrfSecret,
      expiresAt.toISOString(),
    ],
  );

  return {
    rawToken,
    csrfToken: csrfSecret,
    sessionId: BigInt(res.rows[0]!.session_id),
    expiresAt,
  };
}

export async function getSessionByRawToken(rawToken: string | undefined | null): Promise<ActiveSession | null> {
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = sha256Hex(rawToken);

  const res = await getPool().query<{
    session_id: string;
    subject_type: SessionSubjectType;
    member_id: string | null;
    guest_id: string | null;
    scope_consult_id: string | null;
    auth_stage: SessionAuthStage;
    mfa_verified_at: Date | null;
    csrf_secret: string;
    expires_at: Date;
  }>(
    `SELECT session_id, subject_type, member_id, guest_id, scope_consult_id,
            auth_stage, mfa_verified_at, csrf_secret, expires_at
     FROM user_session
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()
     LIMIT 1`,
    [tokenHash],
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    sessionId: BigInt(row.session_id),
    subjectType: row.subject_type,
    memberId: row.member_id ? BigInt(row.member_id) : null,
    guestId: row.guest_id ? BigInt(row.guest_id) : null,
    scopeConsultId: row.scope_consult_id ? BigInt(row.scope_consult_id) : null,
    authStage: row.auth_stage,
    mfaVerifiedAt: row.mfa_verified_at ? new Date(row.mfa_verified_at) : null,
    csrfSecret: row.csrf_secret.trim(),
    expiresAt: new Date(row.expires_at),
  };
}

export function extractRawSessionTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

export async function getSessionFromRequest(request: Request): Promise<ActiveSession | null> {
  const raw = extractRawSessionTokenFromRequest(request);
  return getSessionByRawToken(raw);
}

export async function getSessionFromServerCookies(): Promise<ActiveSession | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE_NAME)?.value;
  return getSessionByRawToken(raw);
}

export async function markSessionMfaVerified(sessionId: bigint): Promise<void> {
  await getPool().query(
    `UPDATE user_session
     SET auth_stage = 'ACTIVE', mfa_verified_at = NOW(), updated_at = NOW()
     WHERE session_id = $1 AND revoked_at IS NULL`,
    [sessionId.toString()],
  );
}

export async function bindGuestSessionConsultation(
  sessionId: bigint,
  consultId: bigint,
): Promise<void> {
  await getPool().query(
    `UPDATE user_session
     SET scope_consult_id = $2, updated_at = NOW()
     WHERE session_id = $1 AND subject_type = 'GUEST' AND revoked_at IS NULL`,
    [sessionId.toString(), consultId.toString()],
  );
}

export async function revokeSession(sessionId: bigint): Promise<void> {
  await getPool().query(
    `UPDATE user_session SET revoked_at = NOW(), updated_at = NOW() WHERE session_id = $1`,
    [sessionId.toString()],
  );
}

export async function revokeAllMemberSessions(
  memberId: bigint,
  exceptSessionId?: bigint,
): Promise<void> {
  if (exceptSessionId != null) {
    await getPool().query(
      `UPDATE user_session
       SET revoked_at = NOW(), updated_at = NOW()
       WHERE member_id = $1 AND session_id <> $2 AND revoked_at IS NULL`,
      [memberId.toString(), exceptSessionId.toString()],
    );
  } else {
    await getPool().query(
      `UPDATE user_session
       SET revoked_at = NOW(), updated_at = NOW()
       WHERE member_id = $1 AND revoked_at IS NULL`,
      [memberId.toString()],
    );
  }
}

export function attachSessionCookies(
  response: NextResponse,
  params: { rawToken: string; csrfToken: string; expiresAt: Date },
): void {
  const secure = getEnv().COOKIE_SECURE;
  response.cookies.set(SESSION_COOKIE_NAME, params.rawToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    expires: params.expiresAt,
  });
  response.cookies.set(CSRF_COOKIE_NAME, params.csrfToken, {
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
    expires: params.expiresAt,
  });
}

export function clearSessionCookies(response: NextResponse): void {
  const secure = getEnv().COOKIE_SECURE;
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  response.cookies.set(CSRF_COOKIE_NAME, '', {
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
