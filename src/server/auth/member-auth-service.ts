import { getMailProvider } from '@/server/adapters/mail';
import { writeAuditLog } from '@/server/audit/audit-service';
import { getPool, withTransaction } from '@/server/db/client';
import { encryptField, randomTokenHex, sha256Hex } from '@/server/security/crypto';
import { issueOtpChallenge, verifyOtpChallenge } from '@/server/security/otp';
import { hashPassword, verifyPassword } from '@/server/security/password';
import { globalRateLimiter } from '@/server/security/rate-limit';
import { createSession, revokeAllMemberSessions } from '@/server/security/session';

export class AuthServiceError extends Error {
  status: number;
  code: string;
  retryAfterSec?: number;

  constructor(status: number, code: string, message: string, retryAfterSec?: number) {
    super(message);
    this.name = 'AuthServiceError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface MemberDto {
  id: string;
  email: string;
  name: string;
  loginId: string;
  locale: 'ko' | 'en';
  emailVerifiedAt: string | null;
}

export function getClientIpHash(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return sha256Hex(realIp);
  }
  const forwardedParts = request.headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const rightmostForwarded = forwardedParts?.[forwardedParts.length - 1];
  return sha256Hex(rightmostForwarded || '127.0.0.1');
}

export async function requestEmailChallenge(params: {
  purpose: 'REGISTER' | 'EMAIL_CHANGE' | 'REAUTH';
  email: string;
  ipHash: string;
  requestId: string;
}): Promise<{ expiresAt: string }> {
  const emailNorm = params.email.trim().toLowerCase();
  const rl = globalRateLimiter.checkAndConsume(`otp:${params.purpose}:${params.ipHash}:${emailNorm}`, 5, 10 * 60_000);
  if (!rl.allowed) {
    throw new AuthServiceError(429, 'RATE_LIMITED', '잠시 후 다시 시도해 주세요.', rl.retryAfterSec);
  }

  const issued = await issueOtpChallenge({
    purpose: params.purpose,
    subjectRef: emailNorm,
    ipHash: params.ipHash,
  });

  await getMailProvider().sendMail({
    to: emailNorm,
    subject: '[세무회계 혜윰] 이메일 인증번호 안내',
    text: `세무회계 혜윰(HEYUM TAX & ACCOUNTING) 인증번호: ${issued.rawCodeForMail}\n유효시간: 5분 (본인이 요청하지 않은 경우 무시해 주세요.)`,
  });

  await writeAuditLog({
    actorType: 'ANONYMOUS',
    action: `AUTH_OTP_ISSUED_${params.purpose}`,
    targetType: 'AUTH_CHALLENGE',
    targetId: issued.challengeId.toString(),
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return { expiresAt: issued.expiresAt.toISOString() };
}

export async function registerMember(params: {
  name: string;
  loginId: string;
  email: string;
  birthDate: string;
  mobile: string;
  password: string;
  otpCode: string;
  locale: 'ko' | 'en';
  ipHash: string;
  requestId: string;
}): Promise<{
  member: MemberDto;
  session: { rawToken: string; csrfToken: string; expiresAt: Date };
}> {
  const emailNorm = params.email.trim().toLowerCase();
  const loginIdNorm = params.loginId.trim().toLowerCase();

  // Check duplicate account BEFORE consuming OTP so a loginId conflict never burns a valid OTP
  const preDup = await getPool().query<{ member_id: string }>(
    `SELECT member_id FROM member
     WHERE status <> 'WITHDRAWN'
       AND (LOWER(email_norm) = $1 OR LOWER(login_id) = $2)
     LIMIT 1`,
    [emailNorm, loginIdNorm],
  );
  if (preDup.rows[0]) {
    throw new AuthServiceError(409, 'DUPLICATE_ACCOUNT', '이미 사용 중인 이메일 또는 아이디입니다.');
  }

  const otpRes = await verifyOtpChallenge({
    purpose: 'REGISTER',
    subjectRef: emailNorm,
    code: params.otpCode,
  });

  if (!otpRes.ok) {
    throw new AuthServiceError(400, 'OTP_INVALID', '인증번호가 올바르지 않거나 만료되었습니다.');
  }

  const passwordHash = await hashPassword(params.password);
  const mobileCipher = encryptField(params.mobile.trim());

  const created = await withTransaction(async (client) => {
    const dup = await client.query<{ member_id: string }>(
      `SELECT member_id FROM member
       WHERE status <> 'WITHDRAWN'
         AND (LOWER(email_norm) = $1 OR LOWER(login_id) = $2)
       LIMIT 1`,
      [emailNorm, loginIdNorm],
    );
    if (dup.rows[0]) {
      throw new AuthServiceError(409, 'DUPLICATE_ACCOUNT', '이미 사용 중인 이메일 또는 아이디입니다.');
    }

    const policies = await client.query<{ policy_id: string; kind: string }>(
      `SELECT policy_id, kind FROM policy_version
       WHERE status = 'ACTIVE' AND locale = $1 AND kind IN ('TERMS', 'MEMBER_PRIVACY')`,
      [params.locale],
    );
    const termsPolicy = policies.rows.find((p) => p.kind === 'TERMS');
    const privacyPolicy = policies.rows.find((p) => p.kind === 'MEMBER_PRIVACY');
    if (!termsPolicy || !privacyPolicy) {
      throw new AuthServiceError(500, 'POLICY_NOT_CONFIGURED', '활성 약관 정보를 찾을 수 없습니다.');
    }

    const ins = await client.query<{
      member_id: string;
      email_norm: string;
      name: string;
      login_id: string;
      locale: 'ko' | 'en';
      email_verified_at: Date;
    }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash, email_verified_at, status, locale)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), 'ACTIVE', $7)
       RETURNING member_id, email_norm, name, login_id, locale, email_verified_at`,
      [emailNorm, params.name.trim(), loginIdNorm, params.birthDate, mobileCipher, passwordHash, params.locale],
    );
    const m = ins.rows[0]!;

    await client.query(
      `INSERT INTO consent_record (member_id, policy_id, purpose, granted)
       VALUES ($1, $2, 'TERMS', TRUE), ($1, $3, 'MEMBER_PRIVACY', TRUE)`,
      [m.member_id, termsPolicy.policy_id, privacyPolicy.policy_id],
    );

    return m;
  });

  const memberId = BigInt(created.member_id);
  const session = await createSession({
    subjectType: 'MEMBER',
    memberId,
    authStage: 'ACTIVE',
  });

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: memberId,
    action: 'MEMBER_REGISTERED',
    targetType: 'MEMBER',
    targetId: created.member_id,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return {
    member: {
      id: created.member_id,
      email: created.email_norm,
      name: created.name,
      loginId: created.login_id,
      locale: created.locale,
      emailVerifiedAt: new Date(created.email_verified_at).toISOString(),
    },
    session,
  };
}

// Dummy Argon2id hash to equalize timing when email does not exist
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export async function startMemberLogin(params: {
  email: string;
  password: string;
  ipHash: string;
  requestId: string;
}): Promise<{ otpRequired: true; expiresAt: string }> {
  const emailNorm = params.email.trim().toLowerCase();
  const rl = globalRateLimiter.checkAndConsume(`login:${params.ipHash}:${emailNorm}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    throw new AuthServiceError(429, 'RATE_LIMITED', '로그인 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.', rl.retryAfterSec);
  }

  const res = await getPool().query<{
    member_id: string;
    password_hash: string;
    status: string;
  }>(
    `SELECT member_id, password_hash, status
     FROM member WHERE LOWER(email_norm) = $1 AND status <> 'WITHDRAWN' LIMIT 1`,
    [emailNorm],
  );

  const row = res.rows[0];
  const valid = await verifyPassword(row?.password_hash ?? DUMMY_PASSWORD_HASH, params.password);

  if (!row || row.status !== 'ACTIVE' || !valid) {
    await writeAuditLog({
      actorType: 'ANONYMOUS',
      action: 'MEMBER_LOGIN_FAILED',
      targetType: 'MEMBER',
      targetId: null,
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
    });
    throw new AuthServiceError(401, 'INVALID_CREDENTIALS', '이메일 또는 비밀번호를 확인해 주세요.');
  }

  const issued = await issueOtpChallenge({
    purpose: 'LOGIN',
    subjectRef: emailNorm,
    ipHash: params.ipHash,
  });

  await getMailProvider().sendMail({
    to: emailNorm,
    subject: '[세무회계 혜윰] 로그인 일회용 인증번호',
    text: `세무회계 혜윰 로그인 인증번호: ${issued.rawCodeForMail}\n유효시간: 5분`,
  });

  return { otpRequired: true, expiresAt: issued.expiresAt.toISOString() };
}

export async function completeMemberLoginOtp(params: {
  email: string;
  code: string;
  ipHash: string;
  requestId: string;
}): Promise<{
  member: MemberDto;
  session: { rawToken: string; csrfToken: string; expiresAt: Date };
}> {
  const emailNorm = params.email.trim().toLowerCase();
  const verified = await verifyOtpChallenge({
    purpose: 'LOGIN',
    subjectRef: emailNorm,
    code: params.code,
  });
  if (!verified.ok) {
    throw new AuthServiceError(401, 'OTP_INVALID', '인증번호가 올바르지 않거나 만료되었습니다.');
  }

  const res = await getPool().query<{
    member_id: string;
    email_norm: string;
    name: string;
    login_id: string;
    locale: 'ko' | 'en';
    email_verified_at: Date | null;
    status: string;
  }>(
    `SELECT member_id, email_norm, name, login_id, locale, email_verified_at, status
     FROM member WHERE LOWER(email_norm) = $1 AND status = 'ACTIVE' LIMIT 1`,
    [emailNorm],
  );

  const m = res.rows[0];
  if (!m) {
    throw new AuthServiceError(401, 'INVALID_CREDENTIALS', '로그인 정보를 확인해 주세요.');
  }

  const memberId = BigInt(m.member_id);
  const session = await createSession({
    subjectType: 'MEMBER',
    memberId,
    authStage: 'ACTIVE',
  });

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: memberId,
    action: 'MEMBER_LOGIN_SUCCESS',
    targetType: 'MEMBER',
    targetId: m.member_id,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return {
    member: {
      id: m.member_id,
      email: m.email_norm,
      name: m.name,
      loginId: m.login_id,
      locale: m.locale,
      emailVerifiedAt: m.email_verified_at ? new Date(m.email_verified_at).toISOString() : null,
    },
    session,
  };
}

export async function requestPasswordReset(params: {
  email: string;
  ipHash: string;
  requestId: string;
}): Promise<void> {
  const emailNorm = params.email.trim().toLowerCase();
  const rl = globalRateLimiter.checkAndConsume(`pwreset:${params.ipHash}:${emailNorm}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    throw new AuthServiceError(429, 'RATE_LIMITED', '잠시 후 다시 시도해 주세요.', rl.retryAfterSec);
  }

  const res = await getPool().query<{ member_id: string }>(
    `SELECT member_id FROM member WHERE LOWER(email_norm) = $1 AND status = 'ACTIVE' LIMIT 1`,
    [emailNorm],
  );
  const row = res.rows[0];
  if (!row) {
    // Generic response: do not reveal account existence
    return;
  }

  const rawToken = randomTokenHex(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 15 * 60_000);

  await getPool().query(
    `INSERT INTO auth_token (member_id, token_hash, purpose, expires_at)
     VALUES ($1, $2, 'PASSWORD_RESET', $3)`,
    [row.member_id, tokenHash, expiresAt.toISOString()],
  );

  await getMailProvider().sendMail({
    to: emailNorm,
    subject: '[세무회계 혜윰] 비밀번호 재설정 안내',
    text: `비밀번호 재설정 링크: /password-reset?token=${rawToken}\n유효시간: 15분 (1회 사용 가능)`,
  });

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: BigInt(row.member_id),
    action: 'PASSWORD_RESET_REQUESTED',
    targetType: 'MEMBER',
    targetId: row.member_id,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });
}

export async function confirmPasswordReset(params: {
  token: string;
  newPassword: string;
  ipHash: string;
  requestId: string;
}): Promise<void> {
  const tokenHash = sha256Hex(params.token.trim());
  const newHash = await hashPassword(params.newPassword);

  const memberId = await withTransaction(async (client) => {
    const res = await client.query<{
      token_id: string;
      member_id: string;
      expires_at: Date;
      used_at: Date | null;
    }>(
      `SELECT token_id, member_id, expires_at, used_at
       FROM auth_token
       WHERE token_hash = $1 AND purpose = 'PASSWORD_RESET'
       FOR UPDATE`,
      [tokenHash],
    );
    const row = res.rows[0];
    if (!row || row.used_at !== null || new Date(row.expires_at).getTime() < Date.now()) {
      throw new AuthServiceError(400, 'INVALID_TOKEN', '재설정 토큰이 유효하지 않거나 만료되었습니다.');
    }

    await client.query(`UPDATE auth_token SET used_at = NOW() WHERE token_id = $1`, [row.token_id]);
    await client.query(
      `UPDATE member SET password_hash = $1, updated_at = NOW() WHERE member_id = $2`,
      [newHash, row.member_id],
    );
    return BigInt(row.member_id);
  });

  await revokeAllMemberSessions(memberId);

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: memberId,
    action: 'PASSWORD_RESET_COMPLETED',
    targetType: 'MEMBER',
    targetId: memberId.toString(),
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });
}
