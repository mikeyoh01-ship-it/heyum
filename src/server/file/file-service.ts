import crypto from 'node:crypto';
import { getMalwareScanner } from '@/server/adapters/scanner';
import { getFileStorage } from '@/server/adapters/storage';
import { writeAuditLog } from '@/server/audit/audit-service';
import { requireMemberSession } from '@/server/auth/guards';
import { getPool } from '@/server/db/client';
import { detectAndValidateFileSignature } from '@/server/file/magic-bytes';
import { requireGuestSession } from '@/server/guest/guest-service';
import { DomainError } from '@/server/http/domain-error';
import { sha256Hex } from '@/server/security/crypto';
import { getSessionFromRequest } from '@/server/security/session';

export interface FileAssetDto {
  fileId: string;
  originalName: string;
  mime: string;
  bytes: number;
  scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED';
  createdAt: string;
}

export async function uploadPrivateConsultationFile(params: {
  request: Request;
  filename: string;
  declaredMime: string;
  buffer: Buffer;
  requestId: string;
  ipHash?: string | null;
}): Promise<FileAssetDto> {
  const session = await getSessionFromRequest(params.request);
  if (!session) {
    throw new DomainError(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  }

  let uploaderMemberId: bigint | null = null;
  let uploaderGuestId: bigint | null = null;
  let actorType: 'MEMBER' | 'GUEST' = 'MEMBER';

  if (session.subjectType === 'MEMBER') {
    const memberCtx = await requireMemberSession(params.request);
    uploaderMemberId = memberCtx.memberId;
    actorType = 'MEMBER';
  } else {
    const guestCtx = await requireGuestSession(params.request, {
      requestId: params.requestId,
      ipHash: params.ipHash,
    });
    uploaderGuestId = guestCtx.guestId;
    actorType = 'GUEST';
  }

  const sig = detectAndValidateFileSignature({
    filename: params.filename,
    declaredMime: params.declaredMime,
    buffer: params.buffer,
  });
  if (!sig.ok) {
    await writeAuditLog({
      actorType,
      actorId: uploaderMemberId ?? uploaderGuestId,
      action: 'FILE_UPLOAD_REJECTED',
      targetType: 'file_asset',
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
      metadata: { reason: sig.code },
    });
    throw new DomainError(400, sig.code, sig.message);
  }

  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const objectKey = `private/${yyyy}/${mm}/${crypto.randomUUID()}`;
  const hashHex = sha256Hex(params.buffer);

  const ins = await getPool().query<{ file_id: string; created_at: Date }>(
    `INSERT INTO file_asset (
       visibility, object_key, original_name, mime, bytes, sha256,
       scan_status, uploaded_by_member_id, uploaded_by_guest_id
     ) VALUES ('PRIVATE', $1, $2, $3, $4, $5, 'PENDING', $6, $7)
     RETURNING file_id, created_at`,
    [
      objectKey,
      sig.safeName,
      sig.canonicalMime,
      params.buffer.length,
      hashHex,
      uploaderMemberId ? uploaderMemberId.toString() : null,
      uploaderGuestId ? uploaderGuestId.toString() : null,
    ],
  );
  const fileId = ins.rows[0]!.file_id;

  const scan = await getMalwareScanner().scanBuffer(params.buffer);

  if (scan.status !== 'CLEAN') {
    await getPool().query(
      `UPDATE file_asset
       SET scan_status = $1, deleted_at = NOW(), updated_at = NOW()
       WHERE file_id = $2`,
      [scan.status, fileId],
    );
    await writeAuditLog({
      actorType,
      actorId: uploaderMemberId ?? uploaderGuestId,
      action: 'FILE_SCAN_REJECTED',
      targetType: 'file_asset',
      targetId: fileId,
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
      metadata: { scanStatus: scan.status },
    });
    throw new DomainError(
      422,
      scan.status === 'INFECTED' ? 'FILE_INFECTED' : 'FILE_SCAN_FAILED',
      scan.status === 'INFECTED'
        ? '악성코드가 감지되어 파일을 업로드할 수 없습니다.'
        : '파일 보안 검사에 실패했습니다. 잠시 후 다시 시도해 주세요.',
    );
  }

  await getFileStorage().putObject({
    key: objectKey,
    body: params.buffer,
    contentType: sig.canonicalMime,
  });

  await getPool().query(
    `UPDATE file_asset SET scan_status = 'CLEAN', updated_at = NOW() WHERE file_id = $1`,
    [fileId],
  );

  await writeAuditLog({
    actorType,
    actorId: uploaderMemberId ?? uploaderGuestId,
    action: 'FILE_UPLOADED',
    targetType: 'file_asset',
    targetId: fileId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { bytes: params.buffer.length, mime: sig.canonicalMime },
  });

  return {
    fileId,
    originalName: sig.safeName,
    mime: sig.canonicalMime,
    bytes: params.buffer.length,
    scanStatus: 'CLEAN',
    createdAt: new Date(ins.rows[0]!.created_at).toISOString(),
  };
}

export async function downloadAuthorizedFile(params: {
  request: Request;
  fileId: string;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ buffer: Buffer; mime: string; filename: string }> {
  if (!/^\d+$/.test(params.fileId)) {
    throw new DomainError(404, 'FILE_NOT_FOUND', '파일을 찾을 수 없습니다.');
  }

  const session = await getSessionFromRequest(params.request);
  if (!session || session.authStage !== 'ACTIVE') {
    throw new DomainError(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  }

  const fRes = await getPool().query<{
    file_id: string;
    visibility: string;
    object_key: string;
    original_name: string;
    mime: string;
    scan_status: string;
    uploaded_by_member_id: string | null;
    uploaded_by_guest_id: string | null;
    deleted_at: Date | null;
  }>(
    `SELECT file_id, visibility, object_key, original_name, mime,
            scan_status, uploaded_by_member_id, uploaded_by_guest_id, deleted_at
     FROM file_asset
     WHERE file_id = $1
     LIMIT 1`,
    [params.fileId],
  );

  const file = fRes.rows[0];
  if (!file) {
    throw new DomainError(404, 'FILE_NOT_FOUND', '파일을 찾을 수 없습니다.');
  }

  const actorType: 'MEMBER' | 'GUEST' = session.subjectType === 'GUEST' ? 'GUEST' : 'MEMBER';
  const actorId = session.subjectType === 'GUEST' ? session.guestId : session.memberId;

  // Never allow downloading non-CLEAN or deleted files
  if (file.scan_status !== 'CLEAN' || file.deleted_at !== null) {
    await writeAuditLog({
      actorType,
      actorId,
      action: 'FILE_DOWNLOAD_DENIED',
      targetType: 'file_asset',
      targetId: file.file_id,
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
      metadata: { reason: file.scan_status !== 'CLEAN' ? 'NOT_CLEAN' : 'DELETED' },
    });
    throw new DomainError(403, 'FILE_NOT_CLEAN', '보안 검사를 통과하지 않았거나 삭제된 파일입니다.');
  }

  // Deterministic lookup of all linked consultations (1 file -> at most 1 consultation, still safe via EXISTS)
  const linkedRes = await getPool().query<{
    consult_id: string;
    member_id: string | null;
    guest_id: string | null;
  }>(
    `SELECT DISTINCT c.consult_id, c.member_id, c.guest_id
     FROM message_file mf
     JOIN consult_message cm ON cm.message_id = mf.message_id
     JOIN consultation c ON c.consult_id = cm.consult_id
     WHERE mf.file_id = $1`,
    [file.file_id],
  );
  const linkedConsults = linkedRes.rows;

  let authorized = false;

  if (session.subjectType === 'GUEST' && session.guestId) {
    if (linkedConsults.length > 0) {
      authorized = linkedConsults.some(
        (c) =>
          session.scopeConsultId?.toString() === c.consult_id &&
          c.guest_id === session.guestId!.toString(),
      );
    } else {
      authorized = file.uploaded_by_guest_id === session.guestId.toString();
    }
  } else if (session.subjectType === 'MEMBER' && session.memberId) {
    // Verify active member account
    const mRes = await getPool().query<{ status: string }>(
      `SELECT status FROM member WHERE member_id = $1 LIMIT 1`,
      [session.memberId.toString()],
    );
    if (mRes.rows[0]?.status !== 'ACTIVE') {
      throw new DomainError(401, 'UNAUTHORIZED', '유효한 회원 계정이 아닙니다.');
    }

    if (linkedConsults.length > 0) {
      if (linkedConsults.some((c) => c.member_id === session.memberId!.toString())) {
        authorized = true;
      } else if (session.mfaVerifiedAt != null) {
        // Only active-assigned TAX_ACCOUNTANT with MFA may download private consultation files
        const staffCheck = await getPool().query(
          `SELECT 1
           FROM staff s
           JOIN member_role mr ON mr.member_id = s.member_id
           JOIN role r ON r.role_id = mr.role_id
           JOIN consult_assignment ca ON ca.staff_id = s.staff_id
           WHERE s.member_id = $1
             AND s.active = TRUE
             AND r.code = 'TAX_ACCOUNTANT'
             AND ca.ended_at IS NULL
             AND EXISTS (
               SELECT 1
               FROM message_file mf
               JOIN consult_message cm ON cm.message_id = mf.message_id
               WHERE mf.file_id = $2 AND cm.consult_id = ca.consult_id
             )
           LIMIT 1`,
          [session.memberId.toString(), file.file_id],
        );
        authorized = staffCheck.rows.length > 0;
      }
    } else {
      authorized = file.uploaded_by_member_id === session.memberId.toString();
    }
  }

  if (!authorized) {
    await writeAuditLog({
      actorType,
      actorId,
      action: 'FILE_DOWNLOAD_DENIED',
      targetType: 'file_asset',
      targetId: file.file_id,
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
    });
    throw new DomainError(403, 'FORBIDDEN', '파일 다운로드 권한이 없습니다.');
  }

  const buffer = await getFileStorage().getObject(file.object_key);

  await writeAuditLog({
    actorType,
    actorId,
    action: 'FILE_DOWNLOADED',
    targetType: 'file_asset',
    targetId: file.file_id,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return {
    buffer,
    mime: file.mime,
    filename: file.original_name,
  };
}
