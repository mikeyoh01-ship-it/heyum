import crypto from 'node:crypto';
import { getPool } from '@/server/db/client';

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|otp|code|secret|body|mobile|phone|email|token|cipher|birth|resident|account)/i;

export function sanitizeAuditMetadata(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!input) return {};
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      result[k] = sanitizeAuditMetadata(v as Record<string, unknown>);
    } else if (typeof v === 'bigint') {
      result[k] = v.toString();
    } else {
      result[k] = v;
    }
  }
  return result;
}

export interface AuditInput {
  actorType: 'MEMBER' | 'GUEST' | 'ADMIN' | 'SYSTEM' | 'ANONYMOUS';
  actorId?: bigint | number | null;
  action: string;
  targetType: string;
  targetId?: string | number | bigint | null;
  result: 'SUCCESS' | 'DENY' | 'ERROR';
  requestId?: string;
  ipHash?: string | null;
  metadata?: Record<string, unknown>;
}

export async function writeAuditLog(input: AuditInput): Promise<void> {
  const pool = getPool();
  const sanitized = sanitizeAuditMetadata(input.metadata);
  await pool.query(
    `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, result, request_id, ip_hash, metadata_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      input.actorType,
      input.actorId != null ? String(input.actorId) : null,
      input.action,
      input.targetType,
      input.targetId != null ? String(input.targetId) : null,
      input.result,
      input.requestId ?? crypto.randomUUID(),
      input.ipHash ?? null,
      JSON.stringify(sanitized),
    ],
  );
}
