'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatBytes, readCsrfCookie } from '@/lib/client-api';
import type { RoleCode } from '@/server/auth/guards';

interface AdminConsultDetail {
  consultId: string;
  publicNo: string;
  categoryCode: string;
  subject: string;
  status: string;
  visibilityRequest: 'PRIVATE' | 'PUBLIC';
  caseConsentGranted: boolean;
  version: number;
  assignedStaffId: string | null;
  assignedStaffName: string | null;
  rawAccessLevel: 'FULL' | 'REVIEW_ONLY' | 'METADATA_ONLY';
  messages: Array<{
    messageId: string;
    type: string;
    body: string;
    createdAt: string;
    files: Array<{ fileId: string; originalName: string; bytes: number }>;
  }>;
}

export function AdminConsultWorkspaceClient({
  detail,
  roles,
  accountants,
}: {
  detail: AdminConsultDetail;
  roles: RoleCode[];
  accountants: Array<{ staffId: string; name: string; email: string }>;
}) {
  const router = useRouter();
  const [version, setVersion] = useState(detail.version);
  const [selectedStaffId, setSelectedStaffId] = useState(
    detail.assignedStaffId ?? accountants[0]?.staffId ?? '',
  );
  const existingDraft = [...detail.messages].reverse().find((m) => m.type === 'ANSWER_DRAFT');
  const [answerBody, setAnswerBody] = useState(existingDraft?.body ?? '');
  const [infoBody, setInfoBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const canAssign = roles.includes('INTAKE_MANAGER') || roles.includes('OPS_ADMIN');
  const canAnswer = detail.rawAccessLevel === 'FULL' && roles.includes('TAX_ACCOUNTANT');

  async function postJson(url: string, body: Record<string, unknown>, okMessage: string) {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.message ?? '요청 처리에 실패했습니다.');
        return null;
      }
      if (typeof data.version === 'number') setVersion(data.version);
      setMsg(okMessage);
      router.refresh();
      return data;
    } catch {
      setErr('네트워크 오류가 발생했습니다.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {msg && <p className="rounded bg-surface-soft p-3 text-xs font-bold text-status-success">{msg}</p>}
      {err && <p className="rounded bg-status-danger-bg p-3 text-xs font-bold text-status-danger">{err}</p>}

      {canAssign && (
        <section className="rounded-lg border border-border-subtle bg-surface-subtle p-4">
          <h2 className="text-xs font-extrabold text-brand-navy">담당 세무사 배정 / 재배정</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              aria-label="담당 세무사 선택"
              value={selectedStaffId}
              onChange={(e) => setSelectedStaffId(e.target.value)}
              className="min-h-10 rounded border border-border-subtle bg-surface-page px-3 text-xs"
            >
              {accountants.map((a) => (
                <option key={a.staffId} value={a.staffId}>
                  {a.name} ({a.email})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !selectedStaffId}
              onClick={() =>
                postJson(
                  `/api/v1/admin/consultations/${detail.consultId}/assign`,
                  { staffId: selectedStaffId, version },
                  '담당 세무사가 배정되었습니다.',
                )
              }
              className="min-h-10 rounded bg-brand-teal px-4 text-xs font-bold text-white hover:bg-brand-teal-hover disabled:opacity-60"
            >
              담당 배정 저장
            </button>
          </div>
        </section>
      )}

      {detail.rawAccessLevel === 'METADATA_ONLY' ? (
        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-5 text-xs text-text-muted">
          원문 격리 정책: 접수 담당자는 배정용 메타데이터만 조회할 수 있으며, 상담 원문 및 첨부파일은 배정된 담당 세무사에게만 공개됩니다.
        </div>
      ) : (
        <section className="space-y-3" data-testid="admin-raw-messages">
          <h2 className="text-sm font-extrabold text-brand-navy">상담 대화 내역</h2>
          {detail.messages.map((m) => (
            <div
              key={m.messageId}
              className={`rounded-lg border p-4 text-xs ${
                m.type === 'ANSWER_DRAFT'
                  ? 'border-status-pending-text bg-status-pending-bg'
                  : m.type === 'ANSWER_PUBLISHED'
                    ? 'border-brand-teal bg-surface-soft'
                    : 'border-border-subtle bg-surface-subtle'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-text-muted">
                <strong className="text-brand-navy">{m.type}</strong>
                <span className="tabular-nums">{m.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-brand-navy">{m.body}</p>
              {m.files.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.files.map((f) => (
                    <a
                      key={f.fileId}
                      href={`/api/v1/files/${f.fileId}`}
                      className="inline-flex min-h-9 items-center rounded border border-border-subtle bg-surface-page px-2.5 text-xs font-bold text-brand-teal hover:underline"
                    >
                      ↓ {f.originalName} ({formatBytes(f.bytes)})
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {canAnswer && (
        <section className="space-y-4 rounded-lg border border-border-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-brand-navy">세무사 답변 작성 (초안 / 발행)</h2>
            {detail.status === 'ACCEPTED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  postJson(
                    `/api/v1/admin/consultations/${detail.consultId}/status`,
                    { status: 'IN_REVIEW', version },
                    '검토 중(IN_REVIEW) 상태로 전환되었습니다.',
                  )
                }
                className="min-h-10 rounded bg-brand-navy px-4 text-xs font-bold text-white"
              >
                검토 시작 (IN_REVIEW)
              </button>
            )}
          </div>

          <textarea
            aria-label="세무사 답변 본문"
            rows={6}
            value={answerBody}
            onChange={(e) => setAnswerBody(e.target.value)}
            placeholder="답변 초안을 작성하거나 의뢰인에게 발행할 최종 답변을 입력해 주세요."
            className="w-full rounded border border-border-subtle p-3 text-sm text-brand-navy"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !answerBody.trim()}
              onClick={() =>
                postJson(
                  `/api/v1/admin/consultations/${detail.consultId}/answers`,
                  { mode: 'DRAFT', body: answerBody.trim(), version },
                  '답변 초안이 저장되었습니다. (의뢰인 비노출)',
                )
              }
              className="min-h-10 rounded border border-brand-teal px-4 text-xs font-bold text-brand-teal hover:bg-surface-soft"
            >
              초안 저장 (비노출)
            </button>
            <button
              type="button"
              disabled={busy || !answerBody.trim()}
              onClick={() =>
                postJson(
                  `/api/v1/admin/consultations/${detail.consultId}/answers`,
                  { mode: 'PUBLISH', body: answerBody.trim(), version },
                  '답변이 발행되어 의뢰인에게 알림이 예약되었습니다.',
                )
              }
              className="min-h-10 rounded bg-brand-teal px-5 text-xs font-bold text-white hover:bg-brand-teal-hover"
            >
              답변 발행 (ANSWERED)
            </button>
          </div>

          {detail.status === 'IN_REVIEW' && (
            <div className="border-t border-border-subtle pt-4">
              <label htmlFor="info-req" className="block text-xs font-bold text-brand-navy">
                추가 자료 요청 (NEED_INFO)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="info-req"
                  type="text"
                  value={infoBody}
                  onChange={(e) => setInfoBody(e.target.value)}
                  placeholder="필요한 증빙 서류 안내"
                  className="min-h-10 flex-1 rounded border border-border-subtle px-3 text-xs"
                />
                <button
                  type="button"
                  disabled={busy || !infoBody.trim()}
                  onClick={() =>
                    postJson(
                      `/api/v1/admin/consultations/${detail.consultId}/request-info`,
                      { body: infoBody.trim(), version },
                      '추가 자료 요청이 전송되었습니다.',
                    )
                  }
                  className="min-h-10 rounded border border-border-strong px-4 text-xs font-bold text-brand-navy"
                >
                  자료 요청
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
