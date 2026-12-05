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
  const [pubTitle, setPubTitle] = useState(detail.subject);
  const [pubSummary, setPubSummary] = useState('');
  const [pubQ, setPubQ] = useState('');
  const [pubA, setPubA] = useState('');
  const [caseTitle, setCaseTitle] = useState('');
  const [caseBg, setCaseBg] = useState('');
  const [caseReview, setCaseReview] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const canAssign = roles.includes('INTAKE_MANAGER') || roles.includes('OPS_ADMIN');
  const canAnswer = detail.rawAccessLevel === 'FULL' && roles.includes('TAX_ACCOUNTANT');
  const canClose =
    detail.status === 'ANSWERED' && (canAnswer || roles.includes('OPS_ADMIN'));
  const canCancel =
    ['RECEIVED', 'ACCEPTED'].includes(detail.status) && canAssign;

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

      {(canClose || canCancel) && (
        <section className="flex flex-wrap gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-4">
          {canClose && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                postJson(
                  `/api/v1/admin/consultations/${detail.consultId}/status`,
                  { status: 'CLOSED', version },
                  '상담이 종료(CLOSED)되었습니다.',
                )
              }
              className="min-h-10 rounded border border-brand-navy px-4 text-xs font-bold text-brand-navy"
            >
              상담 종료 (CLOSED)
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                postJson(
                  `/api/v1/admin/consultations/${detail.consultId}/status`,
                  { status: 'CANCELLED', version },
                  '상담 접수가 취소(CANCELLED)되었습니다.',
                )
              }
              className="min-h-10 rounded border border-status-danger px-4 text-xs font-bold text-status-danger"
            >
              접수 취소 (CANCELLED)
            </button>
          )}
        </section>
      )}

      {canAnswer && detail.visibilityRequest === 'PUBLIC' && (
        <section className="space-y-3 rounded-lg border border-border-subtle p-4">
          <h2 className="text-sm font-extrabold text-brand-navy">공개 상담용 별도 검수 원고 작성 (A03)</h2>
          <p className="text-xs text-text-muted">
            상담 원문을 직접 노출하지 않고 개인정보를 제거한 별도 요약 원고를 작성해 검수자에게 제출합니다.
          </p>
          <input
            aria-label="공개 원고 제목"
            type="text"
            value={pubTitle}
            onChange={(e) => setPubTitle(e.target.value)}
            placeholder="공개 원고 제목"
            className="min-h-10 w-full rounded border border-border-subtle px-3 text-xs"
          />
          <input
            aria-label="공개 원고 한 줄 요약"
            type="text"
            value={pubSummary}
            onChange={(e) => setPubSummary(e.target.value)}
            placeholder="한 줄 요약"
            className="min-h-10 w-full rounded border border-border-subtle px-3 text-xs"
          />
          <textarea
            aria-label="비식별 질문 요지"
            rows={3}
            value={pubQ}
            onChange={(e) => setPubQ(e.target.value)}
            placeholder="비식별 질문 요지"
            className="w-full rounded border border-border-subtle p-2.5 text-xs"
          />
          <textarea
            aria-label="공개용 검토 답변 요약"
            rows={3}
            value={pubA}
            onChange={(e) => setPubA(e.target.value)}
            placeholder="공개용 검토 답변 요약"
            className="w-full rounded border border-border-subtle p-2.5 text-xs"
          />
          <button
            type="button"
            disabled={busy || !pubTitle.trim() || !pubSummary.trim() || !pubQ.trim() || !pubA.trim()}
            onClick={() =>
              postJson(
                `/api/v1/admin/publications/${detail.consultId}/draft`,
                {
                  locale: 'ko',
                  title: pubTitle.trim(),
                  summary: pubSummary.trim(),
                  questionSummary: pubQ.trim(),
                  answerSummary: pubA.trim(),
                },
                '공개용 검수 초안이 저장되었습니다. A03 공개 검수에서 검수 요청하세요.',
              )
            }
            className="min-h-10 rounded bg-brand-navy px-4 text-xs font-bold text-white disabled:opacity-50"
          >
            공개 원고 초안 저장
          </button>
        </section>
      )}

      {canAnswer && detail.caseConsentGranted && ['ANSWERED', 'CLOSED'].includes(detail.status) && (
        <section className="space-y-3 rounded-lg border border-border-subtle p-4">
          <h2 className="text-sm font-extrabold text-brand-navy">익명화 상담사례 전환 초안 (A04)</h2>
          <p className="text-xs text-text-muted">
            의뢰인 사례 동의(CASE_CONSENT)가 확인된 상담입니다. 비식별 사례 초안을 생성합니다.
          </p>
          <input
            aria-label="사례 제목"
            type="text"
            value={caseTitle}
            onChange={(e) => setCaseTitle(e.target.value)}
            placeholder="사례 제목"
            className="min-h-10 w-full rounded border border-border-subtle px-3 text-xs"
          />
          <textarea
            aria-label="사례 배경 (익명화)"
            rows={3}
            value={caseBg}
            onChange={(e) => setCaseBg(e.target.value)}
            placeholder="사례 배경 (개인·기업 식별 정보 제거)"
            className="w-full rounded border border-border-subtle p-2.5 text-xs"
          />
          <textarea
            aria-label="세무 검토 포인트"
            rows={3}
            value={caseReview}
            onChange={(e) => setCaseReview(e.target.value)}
            placeholder="핵심 세무 검토 포인트"
            className="w-full rounded border border-border-subtle p-2.5 text-xs"
          />
          <button
            type="button"
            disabled={busy || !caseTitle.trim() || !caseBg.trim() || !caseReview.trim()}
            onClick={() =>
              postJson(
                '/api/v1/admin/cases',
                {
                  sourceType: 'CONSULTATION',
                  consultId: detail.consultId,
                  categoryCode: detail.categoryCode,
                  illustrationKey: detail.categoryCode,
                  locale: 'ko',
                  title: caseTitle.trim(),
                  background: caseBg.trim(),
                  review: caseReview.trim(),
                },
                '익명화 상담사례 초안이 생성되었습니다. A04 상담사례에서 검수 요청하세요.',
              )
            }
            className="min-h-10 rounded bg-brand-teal px-4 text-xs font-bold text-white disabled:opacity-50"
          >
            상담사례 초안 생성
          </button>
        </section>
      )}
    </div>
  );
}
