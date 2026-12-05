import { getMailProvider } from '@/server/adapters/mail';
import { getEnv } from '@/server/config/env';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';
import { decryptField } from '@/server/security/crypto';

const MAX_ATTEMPTS = 5;

function buildNotificationEmail(
  eventType: string,
  payload: Record<string, unknown>,
  isGuest: boolean,
): { subject: string; text: string } {
  const origin = getEnv().APP_ORIGIN;
  const publicNo = typeof payload.publicNo === 'string' ? payload.publicNo : '';
  const lookupUrl = isGuest ? `${origin}/guest/lookup` : `${origin}/me`;

  switch (eventType) {
    case 'CONSULTATION_RECEIVED':
      return {
        subject: `[세무회계 혜윰] 상담이 접수되었습니다 (${publicNo})`,
        text: [
          `세무회계 혜윰 온라인 상담이 정상 접수되었습니다.`,
          `접수번호: ${publicNo}`,
          `진행 상태 및 답변 확인: ${lookupUrl}`,
          `보안을 위해 이메일에는 상담 본문이 포함되지 않습니다.`,
        ].join('\n'),
      };
    case 'CONSULTATION_ANSWERED':
      return {
        subject: `[세무회계 혜윰] 상담 답변이 등록되었습니다 (${publicNo})`,
        text: [
          `요청하신 세무 상담에 대한 답변이 등록되었습니다.`,
          `접수번호: ${publicNo}`,
          `답변 확인: ${lookupUrl}`,
          `보안을 위해 이메일에는 상담 원문 및 답변 본문이 포함되지 않습니다.`,
        ].join('\n'),
      };
    case 'CONSULTATION_NEED_INFO':
      return {
        subject: `[세무회계 혜윰] 추가 자료 요청 안내 (${publicNo})`,
        text: [
          `담당 세무사가 추가 확인 자료를 요청했습니다.`,
          `접수번호: ${publicNo}`,
          `확인 및 자료 제출: ${lookupUrl}`,
          `보안을 위해 이메일에는 세부 내용이 포함되지 않습니다.`,
        ].join('\n'),
      };
    default:
      return {
        subject: `[세무회계 혜윰] 상담 상태 변경 안내 (${publicNo})`,
        text: `접수번호 ${publicNo}의 상담 상태가 변경되었습니다. 확인: ${lookupUrl}`,
      };
  }
}

export async function processPendingNotifications(
  limit = 20,
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;

  // Atomically claim rows with a 2-minute lease so concurrent workers cannot double-send
  const claimed = await withTransaction(async (client) => {
    const res = await client.query<{
      event_id: string;
      member_id: string | null;
      guest_id: string | null;
      event_type: string;
      payload_json: Record<string, unknown>;
      attempts: number;
    }>(
      `WITH picked AS (
         SELECT event_id
         FROM notification_outbox
         WHERE status IN ('PENDING', 'FAILED') AND next_retry_at <= NOW()
         ORDER BY event_id ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE notification_outbox o
       SET next_retry_at = NOW() + INTERVAL '2 minutes', updated_at = NOW()
       FROM picked
       WHERE o.event_id = picked.event_id
       RETURNING o.event_id, o.member_id, o.guest_id, o.event_type, o.payload_json, o.attempts`,
      [limit],
    );
    return res.rows;
  });

  const mail = getMailProvider();

  for (const row of claimed) {
    try {
      let recipientEmail: string | null = null;
      const isGuest = row.guest_id !== null;

      if (row.member_id) {
        const mRes = await getPool().query<{ email_norm: string | null }>(
          `SELECT email_norm FROM member WHERE member_id = $1 AND status = 'ACTIVE' LIMIT 1`,
          [row.member_id],
        );
        recipientEmail = mRes.rows[0]?.email_norm ?? null;
      } else if (row.guest_id) {
        const gRes = await getPool().query<{ email_cipher: string | null; purged_at: Date | null }>(
          `SELECT email_cipher, purged_at FROM guest_contact WHERE guest_id = $1 LIMIT 1`,
          [row.guest_id],
        );
        if (gRes.rows[0]?.email_cipher && !gRes.rows[0].purged_at) {
          recipientEmail = decryptField(gRes.rows[0].email_cipher);
        }
      }

      if (!recipientEmail) {
        await getPool().query(
          `UPDATE notification_outbox
           SET status = 'DEAD', attempts = attempts + 1, last_error = 'RECIPIENT_UNAVAILABLE', updated_at = NOW()
           WHERE event_id = $1`,
          [row.event_id],
        );
        failed++;
        continue;
      }

      const content = buildNotificationEmail(row.event_type, row.payload_json, isGuest);
      await mail.sendMail({
        to: recipientEmail,
        subject: content.subject,
        text: content.text,
      });

      await getPool().query(
        `UPDATE notification_outbox
         SET status = 'SENT', attempts = attempts + 1, last_error = NULL, updated_at = NOW()
         WHERE event_id = $1 AND status IN ('PENDING', 'FAILED')`,
        [row.event_id],
      );
      sent++;
    } catch (err) {
      const nextAttempts = row.attempts + 1;
      const backoffSeconds = Math.min(3600, 30 * Math.pow(2, nextAttempts - 1));
      const errMsg = err instanceof Error ? err.message.slice(0, 200) : 'SEND_ERROR';

      await getPool().query(
        `UPDATE notification_outbox
         SET status = CASE WHEN attempts + 1 >= $1 THEN 'DEAD' ELSE 'FAILED' END,
             attempts = attempts + 1,
             next_retry_at = NOW() + ($2::int || ' seconds')::interval,
             last_error = $3,
             updated_at = NOW()
         WHERE event_id = $4 AND status IN ('PENDING', 'FAILED')`,
        [MAX_ATTEMPTS, backoffSeconds, errMsg, row.event_id],
      );
      failed++;
    }
  }

  return { sent, failed };
}

export async function listNotifications(params?: { status?: string; page?: number; size?: number }) {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 20));
  const offset = (page - 1) * size;
  const statusFilter = params?.status?.trim().toUpperCase() || null;

  const res = await getPool().query<{
    event_id: string;
    event_type: string;
    payload_json: Record<string, unknown>;
    status: string;
    attempts: number;
    last_error: string | null;
    next_retry_at: Date;
    created_at: Date;
  }>(
    `SELECT event_id, event_type, payload_json, status, attempts, last_error, next_retry_at, created_at
     FROM notification_outbox
     WHERE ($1::text IS NULL OR status = $1)
     ORDER BY event_id DESC
     LIMIT $2 OFFSET $3`,
    [statusFilter, size, offset],
  );

  return {
    page,
    size,
    items: res.rows.map((r) => ({
      eventId: r.event_id,
      eventType: r.event_type,
      payload: r.payload_json,
      status: r.status,
      attempts: r.attempts,
      lastError: r.last_error,
      nextRetryAt: new Date(r.next_retry_at).toISOString(),
      createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}

export async function retryNotification(eventId: string): Promise<{ eventId: string; status: 'PENDING' }> {
  if (!/^\d+$/.test(eventId)) {
    throw new DomainError(404, 'NOTIFICATION_NOT_FOUND', '알림 이벤트를 찾을 수 없습니다.');
  }
  const res = await getPool().query(
    `UPDATE notification_outbox
     SET status = 'PENDING', attempts = 0, next_retry_at = NOW(), last_error = NULL, updated_at = NOW()
     WHERE event_id = $1 AND status IN ('FAILED', 'DEAD')
     RETURNING event_id`,
    [eventId],
  );
  if (!res.rows[0]) {
    throw new DomainError(404, 'NOTIFICATION_NOT_RETRYABLE', '재시도 가능한 알림 이벤트가 아닙니다.');
  }
  return { eventId, status: 'PENDING' };
}

export async function listAuditLogs(params?: { action?: string; result?: string; page?: number; size?: number }) {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 30));
  const offset = (page - 1) * size;
  const action = params?.action?.trim() || null;
  const result = params?.result?.trim().toUpperCase() || null;

  const res = await getPool().query<{
    audit_id: string;
    actor_type: string;
    actor_id: string | null;
    action: string;
    target_type: string;
    target_id: string | null;
    result: string;
    request_id: string;
    metadata_json: Record<string, unknown>;
    created_at: Date;
  }>(
    `SELECT audit_id, actor_type, actor_id, action, target_type, target_id,
            result, request_id, metadata_json, created_at
     FROM audit_log
     WHERE ($1::text IS NULL OR action = $1)
       AND ($2::text IS NULL OR result = $2)
     ORDER BY created_at DESC, audit_id DESC
     LIMIT $3 OFFSET $4`,
    [action, result, size, offset],
  );

  return {
    page,
    size,
    items: res.rows.map((r) => ({
      auditId: r.audit_id,
      actorType: r.actor_type,
      actorId: r.actor_id,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      result: r.result,
      requestId: r.request_id,
      metadata: r.metadata_json,
      createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}
