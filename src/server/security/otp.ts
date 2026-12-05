import crypto from 'node:crypto';
import { withTransaction } from '@/server/db/client';
import { hmacSha256, timingSafeEqualHex } from '@/server/security/crypto';

export type OtpPurpose =
  | 'REGISTER'
  | 'LOGIN'
  | 'GUEST_APPLY'
  | 'GUEST_LOOKUP'
  | 'EMAIL_CHANGE'
  | 'REAUTH';

export class OtpError extends Error {
  code: 'OTP_COOLDOWN' | 'OTP_INVALID' | 'OTP_EXPIRED' | 'OTP_EXHAUSTED';
  retryAfterSec?: number;

  constructor(
    code: 'OTP_COOLDOWN' | 'OTP_INVALID' | 'OTP_EXPIRED' | 'OTP_EXHAUSTED',
    message: string,
    retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'OtpError';
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

export async function issueOtpChallenge(params: {
  purpose: OtpPurpose;
  subjectRef: string;
  scopeConsultId?: bigint | null;
  ipHash?: string | null;
}): Promise<{ challengeId: bigint; expiresAt: Date; rawCodeForMail: string }> {
  const normalizedSubject = params.subjectRef.trim().toLowerCase();
  const scopeId = params.scopeConsultId != null ? params.scopeConsultId.toString() : null;

  return withTransaction(async (client) => {
    const recent = await client.query<{ created_at: Date }>(
      `SELECT created_at FROM auth_challenge
       WHERE purpose = $1 AND subject_ref = $2
         AND ($3::bigint IS NULL AND scope_consult_id IS NULL OR scope_consult_id = $3::bigint)
       ORDER BY created_at DESC
       LIMIT 1`,
      [params.purpose, normalizedSubject, scopeId],
    );

    if (recent.rows[0]) {
      const elapsed = Date.now() - new Date(recent.rows[0].created_at).getTime();
      if (elapsed < OTP_COOLDOWN_MS) {
        const retryAfterSec = Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
        throw new OtpError(
          'OTP_COOLDOWN',
          '인증번호 재발송 제한 시간이 지나지 않았습니다.',
          retryAfterSec,
        );
      }
    }

    const rawCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHmac = hmacSha256(
      `OTP:${params.purpose}:${normalizedSubject}:${scopeId ?? 'none'}`,
      rawCode,
    );
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    const ins = await client.query<{ challenge_id: string }>(
      `INSERT INTO auth_challenge (purpose, subject_ref, scope_consult_id, code_hmac, expires_at, attempts, max_attempts, ip_hash)
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7)
       RETURNING challenge_id`,
      [
        params.purpose,
        normalizedSubject,
        scopeId,
        codeHmac,
        expiresAt.toISOString(),
        OTP_MAX_ATTEMPTS,
        params.ipHash ?? null,
      ],
    );

    return {
      challengeId: BigInt(ins.rows[0]!.challenge_id),
      expiresAt,
      rawCodeForMail: rawCode,
    };
  });
}

export async function verifyOtpChallenge(params: {
  purpose: OtpPurpose;
  subjectRef: string;
  scopeConsultId?: bigint | null;
  code: string;
}): Promise<
  | { ok: true; challengeId: bigint }
  | { ok: false; reason: 'INVALID' | 'EXPIRED' | 'EXHAUSTED' }
> {
  const normalizedSubject = params.subjectRef.trim().toLowerCase();
  const normalizedCode = params.code.trim();
  const scopeId = params.scopeConsultId != null ? params.scopeConsultId.toString() : null;

  if (!/^\d{6}$/.test(normalizedCode)) {
    return { ok: false, reason: 'INVALID' };
  }

  return withTransaction(async (client) => {
    const res = await client.query<{
      challenge_id: string;
      code_hmac: string;
      expires_at: Date;
      attempts: number;
      max_attempts: number;
      used_at: Date | null;
    }>(
      `SELECT challenge_id, code_hmac, expires_at, attempts, max_attempts, used_at
       FROM auth_challenge
       WHERE purpose = $1 AND subject_ref = $2
         AND ($3::bigint IS NULL AND scope_consult_id IS NULL OR scope_consult_id = $3::bigint)
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [params.purpose, normalizedSubject, scopeId],
    );

    const row = res.rows[0];
    if (!row || row.used_at !== null) {
      return { ok: false, reason: 'INVALID' };
    }

    if (row.attempts >= row.max_attempts) {
      return { ok: false, reason: 'EXHAUSTED' };
    }

    if (new Date(row.expires_at).getTime() < Date.now()) {
      return { ok: false, reason: 'EXPIRED' };
    }

    const expectedHmac = hmacSha256(
      `OTP:${params.purpose}:${normalizedSubject}:${scopeId ?? 'none'}`,
      normalizedCode,
    );

    if (!timingSafeEqualHex(row.code_hmac.trim(), expectedHmac)) {
      const nextAttempts = row.attempts + 1;
      await client.query(
        `UPDATE auth_challenge SET attempts = $1 WHERE challenge_id = $2`,
        [nextAttempts, row.challenge_id],
      );
      return {
        ok: false,
        reason: nextAttempts >= row.max_attempts ? 'EXHAUSTED' : 'INVALID',
      };
    }

    await client.query(
      `UPDATE auth_challenge SET used_at = NOW() WHERE challenge_id = $1`,
      [row.challenge_id],
    );

    return { ok: true, challengeId: BigInt(row.challenge_id) };
  });
}
