import { writeAuditLog } from '@/server/audit/audit-service';
import { getPool, withTransaction } from '@/server/db/client';
import { decryptField, encryptField } from '@/server/security/crypto';
import { verifyPassword } from '@/server/security/password';
import { globalRateLimiter } from '@/server/security/rate-limit';
import { createSession, markSessionMfaVerified } from '@/server/security/session';
import { generateTotpSetup, hashRecoveryCode, verifyTotpCode } from '@/server/security/totp';
import { AuthServiceError } from './member-auth-service';

const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export async function startAdminLogin(params: {
  email: string;
  password: string;
  ipHash: string;
  requestId: string;
}): Promise<{
  authStage: 'PENDING_MFA_SETUP' | 'PENDING_MFA_VERIFY';
  session: { rawToken: string; csrfToken: string; expiresAt: Date };
}> {
  const emailNorm = params.email.trim().toLowerCase();
  const rl = globalRateLimiter.checkAndConsume(`admin-login:${params.ipHash}:${emailNorm}`, 8, 10 * 60_000);
  if (!rl.allowed) {
    throw new AuthServiceError(429, 'RATE_LIMITED', '잠시 후 다시 시도해 주세요.', rl.retryAfterSec);
  }

  const res = await getPool().query<{
    member_id: string;
    password_hash: string;
    status: string;
    staff_id: string | null;
    staff_active: boolean | null;
    mfa_enabled_at: Date | null;
  }>(
    `SELECT m.member_id, m.password_hash, m.status, s.staff_id, s.active AS staff_active, s.mfa_enabled_at
     FROM member m
     LEFT JOIN staff s ON s.member_id = m.member_id
     WHERE LOWER(m.email_norm) = $1 AND m.status <> 'WITHDRAWN'
     LIMIT 1`,
    [emailNorm],
  );

  const row = res.rows[0];
  const ok = await verifyPassword(row?.password_hash ?? DUMMY_HASH, params.password);

  if (!row || row.status !== 'ACTIVE' || !row.staff_id || !row.staff_active || !ok) {
    await writeAuditLog({
      actorType: 'ANONYMOUS',
      action: 'ADMIN_LOGIN_FAILED',
      targetType: 'STAFF',
      targetId: null,
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
    });
    throw new AuthServiceError(401, 'INVALID_CREDENTIALS', '관리자 인증 정보를 확인해 주세요.');
  }

  const authStage = row.mfa_enabled_at ? 'PENDING_MFA_VERIFY' : 'PENDING_MFA_SETUP';
  const session = await createSession({
    subjectType: 'MEMBER',
    memberId: BigInt(row.member_id),
    authStage,
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: BigInt(row.member_id),
    action: 'ADMIN_PASSWORD_VERIFIED',
    targetType: 'STAFF',
    targetId: row.staff_id,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { authStage },
  });

  return { authStage, session };
}

export async function setupAdminMfa(params: {
  staffId: bigint;
  memberId: bigint;
  email: string;
  ipHash: string;
  requestId: string;
}): Promise<{ secret: string; otpauthUrl: string; recoveryCodes: string[] }> {
  const staffRes = await getPool().query<{ mfa_enabled_at: Date | null }>(
    `SELECT mfa_enabled_at FROM staff WHERE staff_id = $1`,
    [params.staffId.toString()],
  );
  if (staffRes.rows[0]?.mfa_enabled_at) {
    throw new AuthServiceError(409, 'MFA_ALREADY_ENABLED', '이미 MFA가 설정되어 있습니다.');
  }

  const bundle = generateTotpSetup(params.email);
  const secretCipher = encryptField(bundle.secret);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE staff SET mfa_secret_cipher = $1, updated_at = NOW() WHERE staff_id = $2`,
      [secretCipher, params.staffId.toString()],
    );
    await client.query(`DELETE FROM staff_recovery_code WHERE staff_id = $1`, [
      params.staffId.toString(),
    ]);
    for (const rc of bundle.recoveryCodes) {
      await client.query(
        `INSERT INTO staff_recovery_code (staff_id, code_hash) VALUES ($1, $2)`,
        [params.staffId.toString(), hashRecoveryCode(rc)],
      );
    }
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.memberId,
    action: 'ADMIN_MFA_SETUP_INITIATED',
    targetType: 'STAFF',
    targetId: params.staffId.toString(),
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return bundle;
}

export async function verifyAdminMfa(params: {
  sessionId: bigint;
  staffId: bigint;
  memberId: bigint;
  code: string;
  ipHash: string;
  requestId: string;
}): Promise<void> {
  const rl = globalRateLimiter.checkAndConsume(`admin-mfa:${params.staffId.toString()}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    throw new AuthServiceError(429, 'RATE_LIMITED', 'MFA 시도 횟수를 초과했습니다.', rl.retryAfterSec);
  }

  const staffRes = await getPool().query<{ mfa_secret_cipher: string | null; mfa_enabled_at: Date | null }>(
    `SELECT mfa_secret_cipher, mfa_enabled_at FROM staff WHERE staff_id = $1`,
    [params.staffId.toString()],
  );
  const row = staffRes.rows[0];
  if (!row?.mfa_secret_cipher) {
    throw new AuthServiceError(400, 'MFA_NOT_INITIALIZED', '먼저 MFA 등록을 완료해 주세요.');
  }

  const secret = decryptField(row.mfa_secret_cipher);
  let verified = verifyTotpCode(secret, params.code);

  if (!verified && row.mfa_enabled_at) {
    // Allow one-time recovery code if MFA is already enabled
    const rcHash = hashRecoveryCode(params.code);
    const rcUpdate = await getPool().query<{ code_id: string }>(
      `UPDATE staff_recovery_code
       SET used_at = NOW()
       WHERE staff_id = $1 AND code_hash = $2 AND used_at IS NULL
       RETURNING code_id`,
      [params.staffId.toString(), rcHash],
    );
    if (rcUpdate.rows[0]) {
      verified = true;
    }
  }

  if (!verified) {
    await writeAuditLog({
      actorType: 'ADMIN',
      actorId: params.memberId,
      action: 'ADMIN_MFA_VERIFY_FAILED',
      targetType: 'STAFF',
      targetId: params.staffId.toString(),
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
    });
    throw new AuthServiceError(401, 'MFA_INVALID', '인증 코드가 올바르지 않습니다.');
  }

  if (!row.mfa_enabled_at) {
    await getPool().query(
      `UPDATE staff SET mfa_enabled_at = NOW(), updated_at = NOW() WHERE staff_id = $1`,
      [params.staffId.toString()],
    );
  }

  await markSessionMfaVerified(params.sessionId);

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.memberId,
    action: 'ADMIN_MFA_VERIFIED',
    targetType: 'STAFF',
    targetId: params.staffId.toString(),
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });
}
