import { z } from 'zod';
import { getMailProvider } from '@/server/adapters/mail';
import { writeAuditLog } from '@/server/audit/audit-service';
import { getEnv } from '@/server/config/env';
import {
  attachVerifiedFilesToMessage,
  findActivePolicyId,
  generatePublicNo,
  loadClientVisibleMessages,
  MAX_FILES_PER_MESSAGE,
  normalizeIdempotencyKey,
  type ConsultationMessageDto,
} from '@/server/consultation/consultation-service';
import { assertStatusTransition, type ConsultStatus } from '@/server/consultation/state-machine';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';
import { encryptField, hmacSha256 } from '@/server/security/crypto';
import { assertCsrfValid, CsrfError } from '@/server/security/csrf';
import { issueOtpChallenge, OtpError, verifyOtpChallenge } from '@/server/security/otp';
import {
  createSession,
  getSessionFromRequest,
  type ActiveSession,
} from '@/server/security/session';

export interface GuestContext {
  session: ActiveSession;
  guestId: bigint;
  scopeConsultId: bigint | null;
}

export const guestChallengeSchema = z
  .object({
    purpose: z.enum(['GUEST_APPLY', 'GUEST_LOOKUP']),
    email: z.string().trim().email().max(254),
    publicNo: z.string().trim().min(4).max(40).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.purpose === 'GUEST_LOOKUP' && !data.publicNo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['publicNo'],
        message: '접수번호를 입력해 주세요.',
      });
    }
  });

export const guestVerifySchema = z
  .object({
    purpose: z.enum(['GUEST_APPLY', 'GUEST_LOOKUP']),
    email: z.string().trim().email().max(254),
    publicNo: z.string().trim().min(4).max(40).optional(),
    code: z.string().trim().regex(/^\d{6}$/, '6자리 인증번호를 입력해 주세요.'),
  })
  .superRefine((data, ctx) => {
    if (data.purpose === 'GUEST_LOOKUP' && !data.publicNo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['publicNo'],
        message: '접수번호를 입력해 주세요.',
      });
    }
  });

export const createGuestConsultationSchema = z.object({
  categoryCode: z.string().trim().min(1).max(40),
  serviceCode: z.string().trim().min(1).max(40).optional().nullable(),
  applicantType: z.enum(['INDIVIDUAL', 'SOLE_PROPRIETOR', 'CORPORATION', 'OTHER']),
  subject: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(5000),
  visibilityRequest: z.literal('PRIVATE').optional().default('PRIVATE'),
  caseConsent: z.literal(false).optional().default(false),
  agreePrivacy: z.literal(true, {
    errorMap: () => ({ message: '비회원 개인정보 수집·이용에 동의해 주세요.' }),
  }),
  fileIds: z.array(z.string().regex(/^\d+$/)).max(MAX_FILES_PER_MESSAGE).optional().default([]),
});

export function guestEmailHmac(email: string): string {
  return hmacSha256('GUEST_EMAIL', email.trim().toLowerCase());
}

export async function requireGuestSession(
  request: Request,
  options?: { skipCsrf?: boolean; expectedPublicNo?: string; requestId?: string; ipHash?: string | null },
): Promise<GuestContext> {
  const session = await getSessionFromRequest(request);
  if (!session || session.subjectType !== 'GUEST' || !session.guestId || session.authStage !== 'ACTIVE') {
    throw new DomainError(401, 'UNAUTHORIZED', '비회원 이메일 인증이 필요합니다.');
  }

  if (!options?.skipCsrf) {
    try {
      assertCsrfValid(request, session);
    } catch (err) {
      if (err instanceof CsrfError) {
        throw new DomainError(403, 'CSRF_INVALID', '보안 토큰 검증에 실패했습니다.');
      }
      throw err;
    }
  }

  if (options?.expectedPublicNo) {
    if (session.scopeConsultId == null) {
      throw new DomainError(403, 'FORBIDDEN', '조회 권한이 없는 상담입니다.');
    }
    const cRes = await getPool().query<{ consult_id: string; guest_id: string | null }>(
      `SELECT consult_id, guest_id FROM consultation WHERE public_no = $1 LIMIT 1`,
      [options.expectedPublicNo.trim().toUpperCase()],
    );
    const row = cRes.rows[0];
    if (
      !row ||
      row.consult_id !== session.scopeConsultId.toString() ||
      row.guest_id !== session.guestId.toString()
    ) {
      await writeAuditLog({
        actorType: 'GUEST',
        actorId: session.guestId,
        action: 'GUEST_SCOPE_DENIED',
        targetType: 'consultation',
        targetId: options.expectedPublicNo,
        result: 'DENY',
        requestId: options.requestId,
        ipHash: options.ipHash,
      });
      throw new DomainError(403, 'FORBIDDEN', '인증된 접수번호의 상담만 조회·수정할 수 있습니다.');
    }
  }

  return {
    session,
    guestId: session.guestId,
    scopeConsultId: session.scopeConsultId,
  };
}

export async function requestGuestChallenge(params: {
  input: z.infer<typeof guestChallengeSchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ ok: true; expiresInSec: number }> {
  const normEmail = params.input.email.trim().toLowerCase();

  if (params.input.purpose === 'GUEST_APPLY') {
    const otp = await issueOtpChallenge({
      purpose: 'GUEST_APPLY',
      subjectRef: normEmail,
      scopeConsultId: null,
      ipHash: params.ipHash,
    });
    await getMailProvider().sendMail({
      to: normEmail,
      subject: '[세무회계 혜윰] 비회원 상담 신청 이메일 인증번호',
      text: `비회원 온라인 상담 신청을 위한 인증번호는 ${otp.rawCodeForMail} 입니다. (5분 이내 입력)`,
    });
    return { ok: true, expiresInSec: 300 };
  }

  // GUEST_LOOKUP: never reveal whether publicNo or email exists
  const publicNo = params.input.publicNo!.trim().toUpperCase();
  const emailHmac = guestEmailHmac(normEmail);

  const match = await getPool().query<{ consult_id: string }>(
    `SELECT c.consult_id
     FROM consultation c
     JOIN guest_contact gc ON gc.guest_id = c.guest_id
     WHERE c.public_no = $1 AND gc.email_lookup_hmac = $2 AND gc.purged_at IS NULL
     LIMIT 1`,
    [publicNo, emailHmac],
  );

  if (match.rows[0]) {
    const consultId = BigInt(match.rows[0].consult_id);
    try {
      const otp = await issueOtpChallenge({
        purpose: 'GUEST_LOOKUP',
        subjectRef: normEmail,
        scopeConsultId: consultId,
        ipHash: params.ipHash,
      });
      await getMailProvider().sendMail({
        to: normEmail,
        subject: '[세무회계 혜윰] 비회원 상담 조회 이메일 인증번호',
        text: `접수번호(${publicNo}) 조회를 위한 인증번호는 ${otp.rawCodeForMail} 입니다. (5분 이내 입력)`,
      });
    } catch (err) {
      // Do not return 429 cooldown oracle on GUEST_LOOKUP (would reveal existence of publicNo+email)
      if (!(err instanceof OtpError && err.code === 'OTP_COOLDOWN')) {
        throw err;
      }
    }
  }

  return { ok: true, expiresInSec: 300 };
}

export async function verifyGuestChallenge(params: {
  input: z.infer<typeof guestVerifySchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{
  session: { rawToken: string; csrfToken: string; sessionId: bigint; expiresAt: Date };
  guestId: string;
  publicNo: string | null;
}> {
  const normEmail = params.input.email.trim().toLowerCase();
  const emailHmac = guestEmailHmac(normEmail);

  if (params.input.purpose === 'GUEST_APPLY') {
    const ver = await verifyOtpChallenge({
      purpose: 'GUEST_APPLY',
      subjectRef: normEmail,
      scopeConsultId: null,
      code: params.input.code,
    });
    if (!ver.ok) {
      throw new DomainError(400, `OTP_${ver.reason}`, '인증번호가 올바르지 않거나 만료되었습니다.');
    }

    const gcIns = await getPool().query<{ guest_id: string }>(
      `INSERT INTO guest_contact (email_cipher, email_lookup_hmac, verified_at)
       VALUES ($1, $2, NOW())
       RETURNING guest_id`,
      [encryptField(normEmail), emailHmac],
    );
    const guestId = BigInt(gcIns.rows[0]!.guest_id);

    const session = await createSession({
      subjectType: 'GUEST',
      guestId,
      scopeConsultId: null,
      authStage: 'ACTIVE',
    });

    await writeAuditLog({
      actorType: 'GUEST',
      actorId: guestId,
      action: 'GUEST_APPLY_VERIFIED',
      targetType: 'guest_contact',
      targetId: guestId,
      result: 'SUCCESS',
      requestId: params.requestId,
      ipHash: params.ipHash,
    });

    return { session, guestId: guestId.toString(), publicNo: null };
  }

  // GUEST_LOOKUP
  const publicNo = params.input.publicNo!.trim().toUpperCase();
  const match = await getPool().query<{ consult_id: string; guest_id: string }>(
    `SELECT c.consult_id, c.guest_id
     FROM consultation c
     JOIN guest_contact gc ON gc.guest_id = c.guest_id
     WHERE c.public_no = $1 AND gc.email_lookup_hmac = $2 AND gc.purged_at IS NULL
     LIMIT 1`,
    [publicNo, emailHmac],
  );

  if (!match.rows[0]) {
    throw new DomainError(400, 'GUEST_LOOKUP_FAILED', '접수번호, 이메일 또는 인증번호를 확인해 주세요.');
  }

  const consultId = BigInt(match.rows[0].consult_id);
  const guestId = BigInt(match.rows[0].guest_id);

  const ver = await verifyOtpChallenge({
    purpose: 'GUEST_LOOKUP',
    subjectRef: normEmail,
    scopeConsultId: consultId,
    code: params.input.code,
  });
  if (!ver.ok) {
    throw new DomainError(400, 'GUEST_LOOKUP_FAILED', '접수번호, 이메일 또는 인증번호를 확인해 주세요.');
  }

  const session = await createSession({
    subjectType: 'GUEST',
    guestId,
    scopeConsultId: consultId,
    authStage: 'ACTIVE',
  });

  await writeAuditLog({
    actorType: 'GUEST',
    actorId: guestId,
    action: 'GUEST_LOOKUP_VERIFIED',
    targetType: 'consultation',
    targetId: consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { publicNo },
  });

  return { session, guestId: guestId.toString(), publicNo };
}

export async function createGuestConsultation(params: {
  guestCtx: GuestContext;
  locale: 'ko' | 'en';
  input: z.infer<typeof createGuestConsultationSchema>;
  idempotencyKey?: string | null;
  requestId: string;
  ipHash?: string | null;
}): Promise<{
  publicNo: string;
  status: ConsultStatus;
  idempotentReplay: boolean;
}> {
  const idemKey = normalizeIdempotencyKey(params.idempotencyKey);

  let result: {
    consultId: bigint;
    publicNo: string;
    status: ConsultStatus;
    idempotentReplay: boolean;
  };
  try {
    result = await withTransaction(async (client) => {
      if (idemKey) {
        const existing = await client.query<{
          consult_id: string;
          public_no: string;
          status: ConsultStatus;
          guest_id: string | null;
        }>(
          `SELECT consult_id, public_no, status, guest_id
           FROM consultation WHERE idempotency_key = $1 LIMIT 1`,
          [idemKey],
        );
        if (existing.rows[0]) {
          if (existing.rows[0].guest_id !== params.guestCtx.guestId.toString()) {
            throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
          }
          return {
            consultId: BigInt(existing.rows[0].consult_id),
            publicNo: existing.rows[0].public_no,
            status: existing.rows[0].status,
            idempotentReplay: true,
          };
        }
      }

      // Lock user_session row inside TX to prevent concurrent 1-session multi-consultation race
      const sessRow = await client.query<{ scope_consult_id: string | null }>(
        `SELECT scope_consult_id
         FROM user_session
         WHERE session_id = $1 AND subject_type = 'GUEST' AND revoked_at IS NULL
         FOR UPDATE`,
        [params.guestCtx.session.sessionId.toString()],
      );
      if (!sessRow.rows[0]) {
        throw new DomainError(401, 'UNAUTHORIZED', '유효한 비회원 세션이 아닙니다.');
      }
      if (sessRow.rows[0].scope_consult_id !== null) {
        throw new DomainError(
          409,
          'GUEST_SESSION_ALREADY_BOUND',
          '이미 상담이 접수된 비회원 인증 세션입니다. 새 상담은 이메일 재인증 후 신청해 주세요.',
        );
      }

    const catRes = await client.query<{ category_id: string; code: string }>(
      `SELECT category_id, code FROM tax_category WHERE code = $1 LIMIT 1`,
      [params.input.categoryCode.toUpperCase()],
    );
    if (!catRes.rows[0]) {
      throw new DomainError(400, 'INVALID_CATEGORY', '유효하지 않은 세목 분야입니다.');
    }

    let serviceId: string | null = null;
    if (params.input.serviceCode) {
      const svcRes = await client.query<{ service_id: string }>(
        `SELECT service_id FROM service WHERE code = $1 AND active = TRUE LIMIT 1`,
        [params.input.serviceCode],
      );
      if (!svcRes.rows[0]) {
        throw new DomainError(400, 'INVALID_SERVICE', '유효하지 않은 세무 서비스입니다.');
      }
      serviceId = svcRes.rows[0].service_id;
    }

    const guestPolicyId = await findActivePolicyId(client, 'GUEST_PRIVACY', params.locale);
    const publicNo = generatePublicNo();

    // Strictly PRIVATE, member_id NULL, guest_id NOT NULL
    const ins = await client.query<{ consult_id: string; public_no: string; status: ConsultStatus }>(
      `INSERT INTO consultation (
         public_no, member_id, guest_id, category_id, service_id, applicant_type,
         subject, status, visibility_request, idempotency_key
       ) VALUES ($1, NULL, $2, $3, $4, $5, $6, 'RECEIVED', 'PRIVATE', $7)
       RETURNING consult_id, public_no, status`,
      [
        publicNo,
        params.guestCtx.guestId.toString(),
        catRes.rows[0].category_id,
        serviceId,
        params.input.applicantType,
        params.input.subject,
        idemKey,
      ],
    );
    const consultId = ins.rows[0]!.consult_id;

    const msgIns = await client.query<{ message_id: string }>(
      `INSERT INTO consult_message (consult_id, guest_id, body, type)
       VALUES ($1, $2, $3, 'QUESTION')
       RETURNING message_id`,
      [consultId, params.guestCtx.guestId.toString(), params.input.body],
    );

    if (params.input.fileIds.length > 0) {
      await attachVerifiedFilesToMessage(client, {
        consultId,
        messageId: msgIns.rows[0]!.message_id,
        fileIds: params.input.fileIds,
        ownerType: 'GUEST',
        guestId: params.guestCtx.guestId,
      });
    }

    await client.query(
      `INSERT INTO consult_status_history (consult_id, guest_id, from_status, to_status, reason)
       VALUES ($1, $2, NULL, 'RECEIVED', 'GUEST_SUBMITTED')`,
      [consultId, params.guestCtx.guestId.toString()],
    );

    await client.query(
      `INSERT INTO consent_record (guest_id, consult_id, policy_id, purpose, granted)
       VALUES ($1, $2, $3, 'GUEST_PRIVACY', TRUE)`,
      [params.guestCtx.guestId.toString(), consultId, guestPolicyId],
    );

    await client.query(
      `INSERT INTO notification_outbox (guest_id, event_type, payload_json, dedupe_key)
       VALUES ($1, 'CONSULTATION_RECEIVED', $2::jsonb, $3)`,
      [
        params.guestCtx.guestId.toString(),
        JSON.stringify({
          publicNo,
          status: 'RECEIVED',
          categoryCode: catRes.rows[0].code,
        }),
        `consult-received:${publicNo}`,
      ],
    );

      // Bind session scope_consult_id atomically inside the SAME transaction
      await client.query(
        `UPDATE user_session
         SET scope_consult_id = $2, updated_at = NOW()
         WHERE session_id = $1 AND scope_consult_id IS NULL`,
        [params.guestCtx.session.sessionId.toString(), consultId],
      );

      return {
        consultId: BigInt(consultId),
        publicNo,
        status: 'RECEIVED' as ConsultStatus,
        idempotentReplay: false,
      };
    });
  } catch (err) {
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === '23505' && idemKey) {
      const existing = await getPool().query<{
        consult_id: string;
        public_no: string;
        status: ConsultStatus;
        guest_id: string | null;
      }>(
        `SELECT consult_id, public_no, status, guest_id
         FROM consultation WHERE idempotency_key = $1 LIMIT 1`,
        [idemKey],
      );
      if (existing.rows[0] && existing.rows[0].guest_id === params.guestCtx.guestId.toString()) {
        return {
          publicNo: existing.rows[0].public_no,
          status: existing.rows[0].status,
          idempotentReplay: true,
        };
      }
      throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
    }
    throw err;
  }

  if (!result.idempotentReplay) {
    await writeAuditLog({
      actorType: 'GUEST',
      actorId: params.guestCtx.guestId,
      action: 'GUEST_CONSULTATION_CREATED',
      targetType: 'consultation',
      targetId: result.consultId,
      result: 'SUCCESS',
      requestId: params.requestId,
      ipHash: params.ipHash,
      metadata: { publicNo: result.publicNo },
    });
  }

  return {
    publicNo: result.publicNo,
    status: result.status,
    idempotentReplay: result.idempotentReplay,
  };
}

export interface GuestConsultationDetailDto {
  publicNo: string;
  categoryCode: string;
  serviceCode: string | null;
  applicantType: string;
  subject: string;
  status: ConsultStatus;
  createdAt: string;
  updatedAt: string;
  messages: ConsultationMessageDto[];
}

export async function getGuestConsultationDetail(
  guestCtx: GuestContext,
): Promise<GuestConsultationDetailDto> {
  if (!guestCtx.scopeConsultId) {
    throw new DomainError(403, 'FORBIDDEN', '조회 권한이 없는 상담입니다.');
  }

  const res = await getPool().query<{
    consult_id: string;
    public_no: string;
    category_code: string;
    service_code: string | null;
    applicant_type: string;
    subject: string;
    status: ConsultStatus;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT c.consult_id, c.public_no, tc.code AS category_code, s.code AS service_code,
            c.applicant_type, c.subject, c.status, c.created_at, c.updated_at
     FROM consultation c
     JOIN tax_category tc ON tc.category_id = c.category_id
     LEFT JOIN service s ON s.service_id = c.service_id
     WHERE c.consult_id = $1 AND c.guest_id = $2
     LIMIT 1`,
    [guestCtx.scopeConsultId.toString(), guestCtx.guestId.toString()],
  );
  const row = res.rows[0];
  if (!row) {
    throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담 내역을 찾을 수 없습니다.');
  }

  const messages = await loadClientVisibleMessages(row.consult_id);

  return {
    publicNo: row.public_no,
    categoryCode: row.category_code,
    serviceCode: row.service_code,
    applicantType: row.applicant_type,
    subject: row.subject,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    messages,
  };
}

export async function addGuestFollowUp(params: {
  guestCtx: GuestContext;
  body: string;
  fileIds?: string[];
  idempotencyKey?: string | null;
}): Promise<{ messageId: string; status: ConsultStatus; idempotentReplay: boolean }> {
  if (!params.guestCtx.scopeConsultId) {
    throw new DomainError(403, 'FORBIDDEN', '권한이 없는 상담입니다.');
  }
  const consultId = params.guestCtx.scopeConsultId.toString();
  const idemKey = normalizeIdempotencyKey(params.idempotencyKey);

  try {
    return await withTransaction(async (client) => {
    if (idemKey) {
      const existing = await client.query<{
        message_id: string;
        consult_id: string;
        guest_id: string | null;
      }>(
        `SELECT message_id, consult_id, guest_id FROM consult_message WHERE idempotency_key = $1 LIMIT 1`,
        [idemKey],
      );
      if (existing.rows[0]) {
        if (
          existing.rows[0].consult_id !== consultId ||
          existing.rows[0].guest_id !== params.guestCtx.guestId.toString()
        ) {
          throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
        }
        const curStatus = await client.query<{ status: ConsultStatus }>(
          `SELECT status FROM consultation WHERE consult_id = $1`,
          [consultId],
        );
        return {
          messageId: existing.rows[0].message_id,
          status: curStatus.rows[0]!.status,
          idempotentReplay: true,
        };
      }
    }

    const cRes = await client.query<{ status: ConsultStatus; guest_id: string | null }>(
      `SELECT status, guest_id FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [consultId],
    );
    const cur = cRes.rows[0];
    if (!cur || cur.guest_id !== params.guestCtx.guestId.toString()) {
      throw new DomainError(403, 'FORBIDDEN', '권한이 없는 상담입니다.');
    }

    if (cur.status === 'CLOSED' || cur.status === 'CANCELLED') {
      throw new DomainError(409, 'CONSULTATION_CLOSED', '종료되거나 취소된 상담에는 추가 문의를 등록할 수 없습니다.');
    }

    const msgIns = await client.query<{ message_id: string }>(
      `INSERT INTO consult_message (consult_id, guest_id, body, type, idempotency_key)
       VALUES ($1, $2, $3, 'FOLLOW_UP', $4)
       RETURNING message_id`,
      [consultId, params.guestCtx.guestId.toString(), params.body, idemKey],
    );

    if (params.fileIds && params.fileIds.length > 0) {
      await attachVerifiedFilesToMessage(client, {
        consultId,
        messageId: msgIns.rows[0]!.message_id,
        fileIds: params.fileIds,
        ownerType: 'GUEST',
        guestId: params.guestCtx.guestId,
      });
    }

    let nextStatus: ConsultStatus = cur.status;
    if (cur.status === 'NEED_INFO' || cur.status === 'ANSWERED') {
      assertStatusTransition(cur.status, 'IN_REVIEW', 'GUEST');
      nextStatus = 'IN_REVIEW';
      await client.query(
        `UPDATE consultation SET status = 'IN_REVIEW', version = version + 1, updated_at = NOW()
         WHERE consult_id = $1`,
        [consultId],
      );
      await client.query(
        `INSERT INTO consult_status_history (consult_id, guest_id, from_status, to_status, reason)
         VALUES ($1, $2, $3, 'IN_REVIEW', 'GUEST_FOLLOW_UP')`,
        [consultId, params.guestCtx.guestId.toString(), cur.status],
      );
    } else {
      await client.query(`UPDATE consultation SET updated_at = NOW() WHERE consult_id = $1`, [consultId]);
    }

      return {
        messageId: msgIns.rows[0]!.message_id,
        status: nextStatus,
        idempotentReplay: false,
      };
    });
  } catch (err) {
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === '23505' && idemKey) {
      const existing = await getPool().query<{
        message_id: string;
        consult_id: string;
        guest_id: string | null;
      }>(
        `SELECT message_id, consult_id, guest_id
         FROM consult_message WHERE idempotency_key = $1 LIMIT 1`,
        [idemKey],
      );
      if (
        existing.rows[0] &&
        existing.rows[0].consult_id === consultId &&
        existing.rows[0].guest_id === params.guestCtx.guestId.toString()
      ) {
        const curStatus = await getPool().query<{ status: ConsultStatus }>(
          `SELECT status FROM consultation WHERE consult_id = $1`,
          [consultId],
        );
        return {
          messageId: existing.rows[0].message_id,
          status: curStatus.rows[0]!.status,
          idempotentReplay: true,
        };
      }
      throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
    }
    throw err;
  }
}

export async function transitionGuestConsultation(params: {
  guestCtx: GuestContext;
  targetStatus: 'CANCELLED' | 'CLOSED';
  reason?: string;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ status: ConsultStatus }> {
  if (!params.guestCtx.scopeConsultId) {
    throw new DomainError(403, 'FORBIDDEN', '권한이 없는 상담입니다.');
  }
  const consultId = params.guestCtx.scopeConsultId.toString();
  const retentionDays = getEnv().GUEST_RETENTION_DAYS;

  await withTransaction(async (client) => {
    const cRes = await client.query<{ status: ConsultStatus; guest_id: string | null }>(
      `SELECT status, guest_id FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [consultId],
    );
    const cur = cRes.rows[0];
    if (!cur || cur.guest_id !== params.guestCtx.guestId.toString()) {
      throw new DomainError(403, 'FORBIDDEN', '권한이 없는 상담입니다.');
    }

    assertStatusTransition(cur.status, params.targetStatus, 'GUEST');

    if (params.targetStatus === 'CLOSED') {
      await client.query(
        `UPDATE consultation
         SET status = 'CLOSED', version = version + 1, closed_at = NOW(), updated_at = NOW()
         WHERE consult_id = $1`,
        [consultId],
      );
      await client.query(
        `UPDATE guest_contact
         SET purge_at = NOW() + ($2::int || ' days')::interval, updated_at = NOW()
         WHERE guest_id = $1 AND purge_at IS NULL`,
        [params.guestCtx.guestId.toString(), retentionDays],
      );
    } else {
      await client.query(
        `UPDATE consultation
         SET status = 'CANCELLED', version = version + 1, updated_at = NOW()
         WHERE consult_id = $1`,
        [consultId],
      );
      await client.query(
        `UPDATE guest_contact
         SET purge_at = NOW() + ($2::int || ' days')::interval, updated_at = NOW()
         WHERE guest_id = $1 AND purge_at IS NULL`,
        [params.guestCtx.guestId.toString(), retentionDays],
      );
    }

    await client.query(
      `INSERT INTO consult_status_history (consult_id, guest_id, from_status, to_status, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        consultId,
        params.guestCtx.guestId.toString(),
        cur.status,
        params.targetStatus,
        params.reason ?? (params.targetStatus === 'CANCELLED' ? 'GUEST_CANCELLED' : 'GUEST_CLOSED'),
      ],
    );
  });

  await writeAuditLog({
    actorType: 'GUEST',
    actorId: params.guestCtx.guestId,
    action: `GUEST_CONSULTATION_${params.targetStatus}`,
    targetType: 'consultation',
    targetId: consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return { status: params.targetStatus };
}
