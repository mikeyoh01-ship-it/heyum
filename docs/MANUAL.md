# 세무회계 혜윰 (HEYUM TAX & ACCOUNTING) 플랫폼 운영·사용자 매뉴얼

> 기준 코드베이스: Next.js App Router (TypeScript) + Tailwind CSS v4 + PostgreSQL 16 + Docker Compose  
> 관련 명세: [`docs/superpowers/specs/2026-12-05-heyum-platform-design.md`](./superpowers/specs/2026-12-05-heyum-platform-design.md)

---

## 1. 플랫폼 개요

### 1.1 주요 기능 및 범위
- **공개 포털 (`U01~U08`)**: 홈, 9개 세무 서비스, 8개 세목 세무정보 가이드, 공개 승인 온라인상담 목록/상세, 8개 분야 상담사례, 월별 세무일정, 사무소·전문가 소개, 약관/개인정보처리방침, 한영(`ko`/`en`) 전환.
- **상담 및 회원 (`U04`, `U09`)**: 이메일 OTP 기반 회원가입·로그인·비밀번호 재설정, 회원 온라인상담(공개 요청·사례 동의·첨부·후속문의), 비회원 이메일 OTP 비밀 상담 신청·단건 조회, 마이페이지(정보 수정·이메일 변경·동의 철회·탈퇴).
- **관리자 콘솔 (`A01~A08`)**: TOTP 2단계 인증(MFA), 6개 역할 분리(RBAC) 및 상담 원문 격리, 상담 배정·초안/발행 답변·추가자료 요청, 공개 상담 별도 원고 4-eyes 검수·승인·철회, 익명화 상담사례 전환·게시·철회, 한영 CMS·약관 관리, 회원 정지/복구, 알림 Outbox 재시도, 감사로그.
- **미포함(제외) 기능**: AI 세무사 챗봇, 자동 세액 계산 엔진(준비 안내·상담 연결만 제공), 온라인 결제, 세무신고 대행 자동화, 홈택스 직접 API 연계.

### 1.2 로컬 실행 서비스 및 접속 URL

| 구분 | URL / 주소 | 용도 |
|---|---|---|
| 웹 서비스 (Nginx 역프록시) | `http://localhost:8080` | 공개 사이트, 회원/비회원, 관리자 콘솔 |
| 관리자 로그인 | `http://localhost:8080/admin/login` | 운영자 로그인 및 TOTP MFA 등록·인증 |
| 헬스체크 API | `http://localhost:8080/api/v1/health` | 웹 서버 및 PostgreSQL 연결 상태 확인 |
| Mailpit 웹 UI | `http://127.0.0.1:8025` | 개발/검증용 OTP·알림 이메일 수신함 확인 |
| RustFS(S3) 콘솔 | `http://127.0.0.1:9001` | 비공개 첨부파일 오브젝트 스토리지 확인 |
| PostgreSQL 16 | `127.0.0.1:5433` (컨테이너 내부 `db:5432`) | 메인 데이터베이스 (`heyum`) |
| ClamAV (`clamd`) | `127.0.0.1:3310` (컨테이너 내부 `clamav:3310`) | 업로드 첨부파일 악성코드 스캔 |

---

## 2. 설치 · 기동 · 유지보수 명령어

### 2.1 최초 환경 구성
1. 환경 변수 파일 생성: `.env.example`을 복사해 `.env` 생성 후 비밀키(`APP_ENC_KEY` 64자 hex, `APP_HMAC_SECRET` 32자 이상)와 초기 관리자(`BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`) 설정.
2. 로컬 의존성 설치:
   ```bash
   npm ci
   ```
3. Docker Compose 전체 스택(7개 컨테이너: `nginx`, `web`, `worker`, `db`, `mailpit`, `storage`, `clamav`) 빌드 및 기동:
   ```bash
   docker compose up -d --build
   ```
4. DB 마이그레이션 및 초기 데이터 시드(8세목·9서비스·6역할·8가이드·8예시사례·8약관·4세무일정·초기 `SYSTEM_ADMIN` 생성):
   ```bash
   npx tsx --env-file=.env src/server/db/migrate.ts
   npx tsx --env-file=.env src/server/db/seed.ts
   ```

### 2.2 일상 운영 · 검증 명령어
- 컨테이너 상태 확인: `docker compose ps`
- 로그 확인: `docker compose logs -f web worker`
- 정적 검사: `npm run lint`, `npm run typecheck`
- 단위 테스트: `npm run test:unit`
- 통합 테스트(Docker DB/Mailpit/RustFS/ClamAV 실행 상태 필요): `npm run test:integration`
- E2E 테스트(Playwright Chromium 및 `http://localhost:8080` 실행 필요): `npm run test:e2e`

---

## 3. 일반 사용자 매뉴얼 (공개 · 회원 · 비회원)

### 3.1 공개 포털 탐색 및 한영 전환
- **상단 헤더 메뉴(8개 고정)**: `홈(/) → 세무 서비스(/services) → 세무정보(/guides) → 온라인상담(/consultations) → 상담사례(/cases) → 세무일정(/schedules) → 전문가 소개(/about) → 마이페이지(/me)`.
- **서비스/사례 → 상담 연결**: 서비스 상세(`/services/[code]`)나 상담사례 상세(`/cases/[id]`)에서 상담 신청 버튼을 누르면 해당 세목(`category`)과 서비스(`service`) 컨텍스트가 `/consultations/apply`에 자동 전달됩니다.
- **한영 전환 (`ko` / `en`)**: 우측 언어 버튼 클릭 시 `heyum_locale` 쿠키(로그인 시 회원 `locale` 포함)가 변경됩니다. 영문 승인본이 아직 등록되지 않은 CMS 항목은 한국어 승인본과 함께 영문 검수 준비 안내가 표시됩니다.

### 3.2 회원가입 · 로그인 · 비밀번호 재설정
1. **회원가입 (`/register`)**
   - 필수 6항목: **이름**, **아이디**(4~30자 영문·숫자·밑줄), **이메일**, **생년월일**(만 14세 이상), **휴대전화**, **비밀번호**(12~128자, 영문 대/소문자·숫자·특수문자 각 1자 이상).
   - 약관·개인정보 수집·만 14세 이상 확인 동의 후 이메일로 발송된 **6자리 OTP**를 입력해 가입합니다.
   - OTP 규격: **5분 만료**, **5회 오입력 시 폐기**, **60초 재발송 제한**.
2. **로그인 (`/login`)**: 이메일·비밀번호 확인 후 이메일 OTP 검증(또는 로그인 경로)으로 서버 세션이 발급됩니다.
3. **비밀번호 재설정 (`/password-reset`)**: 가입 이메일로 재설정 링크/토큰을 요청해 12~128자 정책에 맞는 새 비밀번호를 설정합니다.

### 3.3 회원 온라인상담 신청 및 관리 (`/consultations/apply`, `/me`)
1. 로그인 상태에서 `/consultations/apply`로 이동해 세목·서비스(선택)·신청자 유형(`INDIVIDUAL`, `SOLE_PROPRIETOR`, `CORPORATION`, `OTHER`)·제목(120자 이하)·본문(5,000자 이하)을 입력합니다.
2. **공개 요청 여부(`visibilityRequest`)**: 기본값은 `PRIVATE`(비공개)이며, `PUBLIC`을 선택하더라도 원문은 공개되지 않고 추후 검수·승인된 별도 요약본만 공개됩니다.
3. **상담사례 활용 동의(`caseConsent`, 선택)**: 미동의 시에도 상담 이용 제한이 없으며, 마이페이지에서 언제든 철회할 수 있습니다.
4. **마이페이지(`/me`) 및 상세(`/me/consultations/[id]`)**:
   - 진행 상태 확인, `NEED_INFO`/`ANSWERED` 상태 시 **후속 문의 및 추가 파일 첨부**
   - `RECEIVED`/`ACCEPTED` 상태 시 **상담 취소(`CANCELLED`)**, `ANSWERED` 상태 시 **상담 종료(`CLOSED`)**
   - 연결된 **사례 활용 동의 철회**(`WITHDRAWN` 즉시 반영)

### 3.4 비회원 OTP 비밀 상담 (`/guest/apply`, `/guest/lookup`)
1. **상담 신청 (`/guest/apply`)**:
   - 이메일 입력 → `인증번호 발송` → 메일(개발 환경 Mailpit)에서 6자리 OTP 확인 후 인증 완료.
   - 비회원 상담은 **항상 `PRIVATE` 비공개**로 강제되며, 공개 요청 및 사례 전환 대상에서 제외됩니다.
   - 접수 완료 화면에 발급되는 **접수번호(`HY-YYYY-XXXXXXXX`)**를 반드시 보관해야 합니다.
2. **단건 조회 및 후속 문의 (`/guest/lookup`)**:
   - **접수번호 + 접수 시 사용한 이메일** 입력 → 이메일 OTP 재인증.
   - 비회원 세션은 인증된 **해당 1건의 상담**과 그 상담에 속한 첨부파일만 조회·후속문의·취소·종료할 수 있습니다.
3. **자동 종료 및 파기 정책**:
   - `ANSWERED` 후 `GUEST_AUTO_CLOSE_DAYS`(기본 30일) 경과 시 자동 `CLOSED` 처리되며, 종료 후 `GUEST_RETENTION_DAYS`(기본 90일) 도래 시 비회원 이메일·상담 본문·첨부파일이 파기됩니다.

### 3.5 첨부파일 업로드 규격
- **허용 확장자**: `.pdf`, `.png`, `.jpg`, `.jpeg`, `.xlsx`, `.docx`, `.hwpx`
- **용량 및 개수 제한**:
  - 단일 파일 최대 **10MB**
  - 메시지 1회당 최대 **5개**
  - 상담 1건당 누적 최대 **50MB**
- **보안 검증**: 확장자·MIME·파일 매직바이트 시그니처 검증 후 S3 비공개 버킷에 저장되며, ClamAV 악성코드 스캔(`CLEAN`) 통과 파일만 인가된 사용자에게 다운로드가 허용됩니다.

### 3.6 회원정보 수정 · 이메일 변경 · 탈퇴 (`/me`)
- **회원정보 수정**: 현재 비밀번호 재확인 후 이름·휴대전화 변경.
- **이메일 변경**: 새 이메일 OTP 인증 확인 후 변경.
- **회원 탈퇴**: 현재 비밀번호 확인 필요. 진행 중 상담이 있는 경우 확인(`confirmCancelActive`) 후 자동 취소·종료 처리되며, 활성 세션 폐기·개인정보 가명화/삭제·비공개 상담 본문 및 첨부 파기·연결된 공개 상담(`consult_publication`) 즉시 철회가 수행됩니다.

---

## 4. 관리자 콘솔 매뉴얼 (`/admin`)

### 4.1 관리자 로그인 및 TOTP MFA 설정 (`/admin/login`)
1. **1차 인증**: 관리자 이메일과 비밀번호를 입력하고 **`다음 (MFA 인증)`** 클릭.
2. **최초 로그인 (`PENDING_MFA_SETUP`)**:
   - 화면에 **`최초 TOTP 인증기 등록`** 영역이 열립니다(QR 이미지 대신 Base32 `Secret` 문자열 제공).
   - 인증기 앱(Google/Microsoft Authenticator, Bitwarden, 1Password 등)에서 **설정 키 입력(수동 등록)**으로 `Secret`을 추가합니다(표준 SHA1, 6자리, 30초).
   - 화면의 **1회용 복구 코드 8개**를 안전한 곳에 보관합니다(초기 등록 시에는 앱의 6자리 코드만 사용 가능, 복구 코드는 등록 완료 이후 분실 시에만 사용 가능).
   - 앱에 표시된 **6자리 코드** 입력 → **`MFA 인증 완료`** 클릭 시 `/admin`으로 이동합니다.
3. **MFA 분실 시**: `SYSTEM_ADMIN` 권한자가 `POST /api/v1/admin/staff/[id]/mfa-reset`으로 대상 운영자의 MFA를 초기화하면 다음 로그인 시 재등록할 수 있습니다.

### 4.2 역할(RBAC) 및 원문 격리 매트릭스

| 역할 코드 | 역할명 | 주요 권한 | 원문 격리 · 제한 사항 |
|---|---|---|---|
| `INTAKE_MANAGER` | 접수 담당자 | 상담 목록 조회, 담당 세무사 배정(`A02`), 접수 취소 | 배정용 메타데이터만 조회 (`consult_message` 원문·첨부 열람 불가) |
| `TAX_ACCOUNTANT` | 담당 세무사 | 배정된 상담 원문/첨부 열람, 초안/발행 답변, 추가자료 요청, 공개/사례 초안 작성(`A02~A04`) | **현재 활성 배정된 상담**만 열람 가능(담당 변경 시 이전 담당자 권한 즉시 회수) |
| `REVIEWER` | 검수자 | 공개 상담 검수/승인/철회(`A03`), 상담사례 승인/철회(`A04`), CMS 승인(`A05`) | 검수 범위만 열람, **4-eyes 원칙** 적용(본인 작성 원고 승인 차단) |
| `CONTENT_EDITOR` | 콘텐츠 편집자 | 서비스·가이드·일정·예시 사례(`EXAMPLE`) 작성·수정·검수 요청(`A04~A05`) | 상담 원문·첨부 및 상담 기반 사례(`CONSULTATION`) 수정 불가 |
| `OPS_ADMIN` | 운영 관리자 | 대시보드(`A01`), 상담 배정/상태, 회원 정지/복구(`A06`), 약관 등록, 알림 재시도(`A07`), 감사로그(`A08`) | 상담 원문·첨부 직접 열람 금지 |
| `SYSTEM_ADMIN` | 시스템 관리자 | 대시보드(`A01`), 직원 MFA 초기화, 회원 관리(`A06`), 약관 등록, 알림(`A07`), 감사로그(`A08`) | **`TAX_ACCOUNTANT`와 동시 부여 불가**, 상담 원문·첨부 열람 금지 |

> **4-eyes 원칙**: 공개 상담(`A03`), 상담사례(`A04`), CMS 콘텐츠(`A05`) 승인 시 작성자(`created_by`)와 승인자(`approved_by`)가 동일하면 기본적으로 `403` 차단됩니다(`ALLOW_SELF_APPROVAL=false` 기본값).

### 4.3 상담 처리 워크플로우 (`A02`)
1. **배정 (`INTAKE_MANAGER` / `OPS_ADMIN`)**: `/admin/consultations/[id]`에서 담당 세무사 선택 후 **`담당 배정 저장`**. 동시 수정 충돌 시 `409` 낙관적 잠금(`version`)이 적용됩니다.
2. **검토 및 답변 (`TAX_ACCOUNTANT`)**:
   - `ACCEPTED` 상태에서 **`검토 시작 (IN_REVIEW)`** 클릭.
   - 추가 자료가 필요하면 **`추가 자료 요청 (NEED_INFO)`** 전송(의뢰인에게 메일 알림 예약).
   - **`초안 저장 (비노출)`**으로 작성 중 답변을 임시 저장(의뢰인 화면·API에 절대 노출되지 않음).
   - 최종 확인 후 **`답변 발행 (ANSWERED)`** 클릭 시 의뢰인에게 열람 가능 상태가 되고 알림이 Outbox에 적재됩니다.
3. **상태 전이 규칙**:
   - `RECEIVED` → `ACCEPTED` (배정 시) / `CANCELLED`
   - `ACCEPTED` → `IN_REVIEW` / `CANCELLED`
   - `IN_REVIEW` → `NEED_INFO` / `ANSWERED`
   - `NEED_INFO` → `IN_REVIEW` (의뢰인 추가 답변 시 자동 복귀)
   - `ANSWERED` → `IN_REVIEW` (의뢰인 후속 문의 시) / `CLOSED` (의뢰인·담당 세무사·운영자 종료)
   - `CLOSED`, `CANCELLED` → 추가 상태 전이 및 후속 문의 불가

### 4.4 공개 상담 검수 (`A03`) 및 상담사례 관리 (`A04`)
- **공개 상담 검수 (`A03`, `/admin/publications`)**:
  1. 의뢰인이 공개 요청(`visibilityRequest='PUBLIC'`)한 상담에 대해 담당 세무사가 `/admin/consultations/[id]`에서 개인정보를 제거한 **공개용 별도 요약 원고** 작성.
  2. **`검수 요청`**(`REQUESTED` → `REVIEWING`) 후 `REVIEWER`가 내용 확인 및 **`승인·게시`**(`PUBLISHED`).
  3. 필요 시 `REVIEWER` 또는 `OPS_ADMIN`이 **`공개 철회`**(`WITHDRAWN`) 실행(즉시 공개 목록/상세에서 숨김).
- **상담사례 관리 (`A04`, `/admin/cases`)**:
  1. `CASE_CONSENT` 동의가 있는 상담만 `/admin/consultations/[id]`에서 **익명화 사례 초안(`DRAFT`)**으로 전환 가능.
  2. `TAX_ACCOUNTANT`(상담 사례) 또는 `CONTENT_EDITOR`(예시 사례)가 **`검수 요청`**(`REVIEWING`) → `REVIEWER`가 **`승인·게시`**(`PUBLISHED`) → 필요 시 **`게시 철회`**(`WITHDRAWN`).

### 4.5 CMS · 회원 · 알림 · 감사로그 (`A05~A08`)
- **콘텐츠 CMS (`A05`, `/admin/contents`)**: `SERVICE`, `GUIDE`, `SCHEDULE` 등 국문/영문 리비전 및 승인 버전 현황 관리(약관 `policy_version` 등록·활성화는 `/api/v1/admin/policies` 지원).
- **회원 관리 (`A06`, `/admin/members`)**: 일반 회원의 `ACTIVE` ↔ `SUSPENDED` 전환(정지 시 해당 회원의 활성 세션 즉시 무효화).
- **알림 Outbox (`A07`, `/admin/notifications`)**: `worker` 컨테이너가 5초 주기로 발송 처리하며, `FAILED`/`DEAD` 상태 알림을 **`재시도 예약`**으로 재큐잉할 수 있습니다. (보안을 위해 상담 원문·답변 본문은 이메일/Outbox 페이로드에 포함되지 않습니다.)
- **감사로그 (`A08`, `/admin/audit`)**: 로그인, MFA, 파일 업로드/다운로드, 배정, 답변 발행, 공개/사례 승인·철회, 탈퇴·정지 이력을 조회하며 비밀번호·OTP·개인정보는 자동 마스킹됩니다.

---

## 5. 운영 전환 및 보안 체크리스트

1. **비밀키·계정 교체**: `.env`의 `POSTGRES_PASSWORD`, `APP_ENC_KEY`, `APP_HMAC_SECRET`, `S3_SECRET_ACCESS_KEY`, `BOOTSTRAP_ADMIN_PASSWORD`를 운영용 난수 값으로 교체하고 `COOKIE_SECURE=true`, `APP_ORIGIN=https://<도메인>` 설정.
2. **외부 이미지 자체 호스팅**: 상용 배포 전 Pexels 사진을 `public/images/`에 자체 호스팅한 뒤 `.env`에서 `ALLOW_PEXELS_IMAGES=false`로 전환.
3. **4-eyes 정책 유지**: 운영 환경에서는 `ALLOW_SELF_APPROVAL=false` 유지.
4. **SMTP·S3·ClamAV 연결**: Mailpit 대신 운영 SMTP 서버 정보로 `SMTP_*` 환경변수 교체, 비공개 S3 버킷 접근 권한(Public Read 차단) 확인, ClamAV 바이러스 시그니처 최신화 유지.
5. **개인정보 입력 금지 안내**: 주민등록번호·계좌번호 등 민감 고유식별정보를 상담 본문에 입력하지 않도록 안내 문구 유지.
