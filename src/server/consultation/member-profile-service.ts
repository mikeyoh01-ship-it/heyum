import { z } from 'zod';
import { getMailProvider } from '@/server/adapters/mail';
import { getFileStorage } from '@/server/adapters/storage';
import { writeAuditLog } from '@/server/audit/audit-service';
import { calculateAgeYears, normalizeMobile } from '@/server/auth/schemas';
import { safeRevalidateTag } from '@/server/consultation/consultation-service';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';
import { encryptField } from '@/server/security/crypto';
import { issueOtpChallenge, verifyOtpChallenge } from '@/server/security/otp';
import { hashPassword, validatePasswordPolicy, verifyPassword } from '@/server/security/password';
import { revokeAllMemberSessions } from '@/server/security/session';

export const updateProfileSchema = z
  .object({
    currentPassword: z.string().min(1, '현재 비밀번호를 입력해 주세요.').max(128),
    name: z.string().trim().min(1).max(50).optional(),
    birthDate: z.string().trim().optional(),
    mobile: z.string().trim().optional(),
    newPassword: z.string().optional(),
    newPasswordConfirm: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.birthDate !== undefined) {
      const age = calculateAgeYears(data.birthDate);
      if (age === null || age < 14) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['birthDate'],
          message: '만 14세 이상의 올바른 생년월일을 입력해 주세요.',
        });
      }
    }
    if (data.mobile !== undefined && !normalizeMobile(data.mobile)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mobile'],
        message: '올바른 휴대전화 번호 형식이 아닙니다.',
      });
    }
    if (data.newPassword !== undefined) {
      if (!validatePasswordPolicy(data.newPassword).ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message:
            '새 비밀번호는 12~128자이며 영문 대/소문자·숫자·특수문자를 각각 1개 이상 포함해야 합니다.',
        });
      }
      if (data.newPassword !== data.newPasswordConfirm) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPasswordConfirm'],
          message: '새 비밀번호 확인이 일치하지 않습니다.',
        });
      }
    }
  });

export const emailChangeRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newEmail: z.string().trim().email().max(254),
});

export const emailChangeConfirmSchema = z.object({
  newEmail: z.string().trim().email().max(254),
  otpCode: z.string().trim().regex(/^\d{6}$/),
});

export const memberWithdrawalSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  confirmCancelActive: z.boolean().optional().default(false),
});

async function assertCurrentPassword(memberId: bigint, currentPassword: string): Promise<void> {
  const res = await getPool().query<{ password_hash: string }>(
    `SELECT password_hash FROM member WHERE member_id = $1 AND status = 'ACTIVE' LIMIT 1`,
    [memberId.toString()],
  );
  const row = res.rows[0];
  if (!row) {
    throw new DomainError(401, 'UNAUTHORIZED', '유효한 회원 계정이 아닙니다.');
  }
  const ok = await verifyPassword(row.password_hash, currentPassword);
  if (!ok) {
    throw new DomainError(401, 'INVALID_PASSWORD', '현재 비밀번호가 일치하지 않습니다.');
  }
}

export async function updateMemberProfile(params: {
  memberId: bigint;
  currentSessionId: bigint;
  input: z.infer<typeof updateProfileSchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ updatedFields: string[] }> {
  await assertCurrentPassword(params.memberId, params.input.currentPassword);

  const updatedFields: string[] = [];
  const sets: string[] = [];
  const values: unknown[] = [];

  if (params.input.name !== undefined) {
    values.push(params.input.name);
    sets.push(`name = $${values.length}`);
    updatedFields.push('name');
  }
  if (params.input.birthDate !== undefined) {
    values.push(params.input.birthDate);
    sets.push(`birth_date = $${values.length}`);
    updatedFields.push('birthDate');
  }
  if (params.input.mobile !== undefined) {
    const normalized = normalizeMobile(params.input.mobile)!;
    values.push(encryptField(normalized));
    sets.push(`mobile_cipher = $${values.length}`);
    updatedFields.push('mobile');
  }
  if (params.input.newPassword !== undefined) {
    const newHash = await hashPassword(params.input.newPassword);
    values.push(newHash);
    sets.push(`password_hash = $${values.length}`);
    updatedFields.push('password');
  }

  if (sets.length > 0) {
    values.push(params.memberId.toString());
    await getPool().query(
      `UPDATE member SET ${sets.join(', ')}, updated_at = NOW() WHERE member_id = $${values.length}`,
      values,
    );
  }

  if (params.input.newPassword !== undefined) {
    await revokeAllMemberSessions(params.memberId, params.currentSessionId);
  }

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: params.memberId,
    action: 'MEMBER_PROFILE_UPDATED',
    targetType: 'member',
    targetId: params.memberId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { updatedFields },
  });

  return { updatedFields };
}

export async function requestMemberEmailChange(params: {
  memberId: bigint;
  currentPassword: string;
  newEmail: string;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ expiresAt: string }> {
  await assertCurrentPassword(params.memberId, params.currentPassword);
  const normNewEmail = params.newEmail.trim().toLowerCase();

  const dup = await getPool().query(
    `SELECT 1 FROM member WHERE LOWER(email_norm) = $1 AND status <> 'WITHDRAWN' LIMIT 1`,
    [normNewEmail],
  );
  if (dup.rows.length > 0) {
    throw new DomainError(409, 'DUPLICATE_EMAIL', '이미 사용 중인 이메일입니다.');
  }

  const otp = await issueOtpChallenge({
    purpose: 'EMAIL_CHANGE',
    subjectRef: `${params.memberId.toString()}:${normNewEmail}`,
    ipHash: params.ipHash,
  });

  await getMailProvider().sendMail({
    to: normNewEmail,
    subject: '[세무회계 혜윰] 이메일 변경 인증번호 안내',
    text: `이메일 변경 확인을 위한 인증번호는 ${otp.rawCodeForMail} 입니다. (5분 이내 입력)`,
  });

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: params.memberId,
    action: 'MEMBER_EMAIL_CHANGE_REQUESTED',
    targetType: 'member',
    targetId: params.memberId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return { expiresAt: otp.expiresAt.toISOString() };
}

export async function confirmMemberEmailChange(params: {
  memberId: bigint;
  currentSessionId: bigint;
  newEmail: string;
  otpCode: string;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ email: string }> {
  const normNewEmail = params.newEmail.trim().toLowerCase();
  const verify = await verifyOtpChallenge({
    purpose: 'EMAIL_CHANGE',
    subjectRef: `${params.memberId.toString()}:${normNewEmail}`,
    code: params.otpCode,
  });
  if (!verify.ok) {
    throw new DomainError(400, `OTP_${verify.reason}`, '인증번호가 유효하지 않거나 만료되었습니다.');
  }

  await getPool().query(
    `UPDATE member
     SET email_norm = $1, email_verified_at = NOW(), updated_at = NOW()
     WHERE member_id = $2 AND status = 'ACTIVE'`,
    [normNewEmail, params.memberId.toString()],
  );

  await revokeAllMemberSessions(params.memberId, params.currentSessionId);

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: params.memberId,
    action: 'MEMBER_EMAIL_CHANGED',
    targetType: 'member',
    targetId: params.memberId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return { email: normNewEmail };
}

export async function withdrawMemberAccount(params: {
  memberId: bigint;
  currentPassword: string;
  confirmCancelActive: boolean;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ cancelledConsultations: number }> {
  await assertCurrentPassword(params.memberId, params.currentPassword);

  const objectKeysToDelete: string[] = [];
  let cancelledConsultations = 0;

  await withTransaction(async (client) => {
    const activeRes = await client.query<{ consult_id: string; status: string }>(
      `SELECT consult_id, status
       FROM consultation
       WHERE member_id = $1 AND status IN ('RECEIVED', 'ACCEPTED', 'IN_REVIEW', 'NEED_INFO')
       FOR UPDATE`,
      [params.memberId.toString()],
    );

    if (activeRes.rows.length > 0 && !params.confirmCancelActive) {
      throw new DomainError(
        409,
        'ACTIVE_CONSULTATIONS_EXIST',
        `진행 중인 상담이 ${activeRes.rows.length}건 있습니다. 자동 취소 후 탈퇴하려면 확인에 동의해 주세요.`,
      );
    }

    for (const row of activeRes.rows) {
      await client.query(
        `UPDATE consultation SET status = 'CANCELLED', version = version + 1, updated_at = NOW()
         WHERE consult_id = $1`,
        [row.consult_id],
      );
      await client.query(
        `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
         VALUES ($1, $2, $3, 'CANCELLED', 'MEMBER_WITHDRAWAL')`,
        [row.consult_id, params.memberId.toString(), row.status],
      );
      cancelledConsultations++;
    }

    // Reset visibility_request to PRIVATE and withdraw all consult_publication linked to this member's consultations
    await client.query(
      `UPDATE consultation
       SET visibility_request = 'PRIVATE', updated_at = NOW()
       WHERE member_id = $1 AND visibility_request <> 'PRIVATE'`,
      [params.memberId.toString()],
    );
    const pubRes = await client.query<{ content_id: string }>(
      `UPDATE consult_publication cp
       SET status = 'WITHDRAWN', version = cp.version + 1, updated_at = NOW()
       FROM consultation c
       WHERE cp.consult_id = c.consult_id AND c.member_id = $1
       RETURNING cp.content_id`,
      [params.memberId.toString()],
    );
    for (const p of pubRes.rows) {
      await client.query(
        `UPDATE content SET status = 'WITHDRAWN', version = version + 1, updated_at = NOW()
         WHERE content_id = $1`,
        [p.content_id],
      );
    }

    // Redact private consultation messages
    await client.query(
      `UPDATE consult_message cm
       SET body = NULL, updated_at = NOW()
       FROM consultation c
       WHERE cm.consult_id = c.consult_id AND c.member_id = $1`,
      [params.memberId.toString()],
    );

    // Mark private files uploaded by member or attached to member's consultations as deleted
    const fileRes = await client.query<{ file_id: string; object_key: string }>(
      `UPDATE file_asset
       SET deleted_at = NOW(), updated_at = NOW()
       WHERE visibility = 'PRIVATE' AND deleted_at IS NULL
         AND (
           uploaded_by_member_id = $1
           OR file_id IN (
             SELECT mf.file_id
             FROM message_file mf
             JOIN consult_message cm ON cm.message_id = mf.message_id
             JOIN consultation c ON c.consult_id = cm.consult_id
             WHERE c.member_id = $1
           )
         )
       RETURNING file_id, object_key`,
      [params.memberId.toString()],
    );
    for (const f of fileRes.rows) {
      objectKeysToDelete.push(f.object_key);
    }

    // Pseudonymize member PII (keeps partial unique index open for re-registration)
    await client.query(
      `UPDATE member
       SET status = 'WITHDRAWN',
           email_norm = NULL,
           login_id = NULL,
           birth_date = NULL,
           mobile_cipher = NULL,
           name = '탈퇴회원',
           withdrawn_at = NOW(),
           updated_at = NOW()
       WHERE member_id = $1`,
      [params.memberId.toString()],
    );

    // Revoke all sessions
    await client.query(
      `UPDATE user_session SET revoked_at = NOW(), updated_at = NOW()
       WHERE member_id = $1 AND revoked_at IS NULL`,
      [params.memberId.toString()],
    );
  });

  // Best-effort S3 deletion outside DB transaction
  if (objectKeysToDelete.length > 0) {
    const storage = getFileStorage();
    for (const key of objectKeysToDelete) {
      try {
        await storage.deleteObject(key);
      } catch {
        // Logged/retried by cleanup job if storage temporarily unavailable
      }
    }
  }

  safeRevalidateTag('public-consultations');

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: params.memberId,
    action: 'MEMBER_WITHDRAWN',
    targetType: 'member',
    targetId: params.memberId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { cancelledConsultations, deletedFileCount: objectKeysToDelete.length },
  });

  return { cancelledConsultations };
}
