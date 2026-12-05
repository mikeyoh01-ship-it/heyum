# AGENTS.md — 세무회계 혜윰 (HEYUM TAX & ACCOUNTING)

> 기준: C안 확정 (Next.js App Router + TypeScript + Tailwind CSS v4 + PostgreSQL)  
> 원본 명세: `docs/request/HEYUM_DEVELOPMENT.md` (V3.4 / 설계서 v1.9)  
> 설계 문서: `docs/superpowers/specs/2026-12-05-heyum-platform-design.md`

---

## 1. 문서 우선순위 및 원본 보존

1. 승인된 변경 요구사항 및 ADR
2. `docs/superpowers/specs/2026-12-05-heyum-platform-design.md`
3. `docs/request/HEYUM_DEVELOPMENT.md`
4. `docs/request/index.html` (UI/UX·레이아웃·SVG 참조 전용)

- `docs/request/**` 원본 파일은 **절대 수정·삭제 금지**.
- 스택 변경(ADR-001): 원본 권장 스택(Spring Boot/MyBatis) 대신 **Next.js(TypeScript) + Tailwind CSS v4 + PostgreSQL** 채택. 단, 도메인·DB 제약·보안·인가·접근성·인수 기준(`T01~T08`, `TC09~TC21`)은 명세와 100% 동일 준수.

---

## 2. 커뮤니케이션, 필수 스킬 설치 및 작업 워크플로우

### 2.1 필수 플러그인·스킬 자동 확인 및 설치
본 프로젝트의 모든 CLI/에이전트 세션은 아래 3개 GitHub 스킬 플러그인을 필수로 사용한다.

| 플러그인 | GitHub 저장소 | 용도 |
|---|---|---|
| `superpowers` | `GitHub: obra/superpowers` | `brainstorming`, `writing-plans`, `executing-plans`, `test-driven-development`, `verification-before-completion` |
| `ui-ux-pro-max` | `GitHub: nextlevelbuilder/ui-ux-pro-max-skill` | UI/UX 디자인 시스템·토큰·접근성·레이아웃 최우선 적용 |
| `caveman` | `GitHub: JuliusBrussee/caveman` | 간결한 기술 응답 모드(기본 활성) |

- 세션 시작 시 `Available skills` 또는 `agy plugin list` / `~/.gemini/config/plugins/`에서 위 3개 중 미설치 항목이 감지되면, 본 작업 진행 전 미설치 플러그인 설치를 안내·실행한다:
  ```bash
  agy plugin install obra/superpowers
  agy plugin install nextlevelbuilder/ui-ux-pro-max-skill
  agy plugin install JuliusBrussee/caveman
  ```
- 설치 완료 후 `SKILL.md`를 로드해 즉시 워크플로우에 반영한다.

### 2.2 언어 및 `caveman` 기본 활성화 프로토콜
- **언어**: 한국어 기본. 코드·식별자·명령어·에러 문자열·기술 용어는 원문 유지.
- **기본 모드 (`caveman`)**: 별도 해제 요청이 없는 한 **기본적으로 `caveman` 스킬 모드를 활성화**한다(결론 먼저, 인사·서론·군더더기 제거, 기술 사실 누락 금지).
- **CLI 시작 시 확인**: 새 CLI 세션의 첫 응답에서 `caveman` 모드 활성화 여부를 사용자에게 짧게 묻고(기본값: 활성 유지), 사용자가 `/caveman off` 또는 `"normal mode"`를 요청한 경우에만 일반 응답 모드로 전환한다.
  - 확인 문구 예: `caveman 모드 기본 활성 상태입니다. 유지할까요? (해제: /caveman off)`

### 2.3 필수 개발·디자인 스킬 적용 순서
1. **모든 개발 프로젝트 최우선 (`brainstorming`)**: 모든 신규 개발·기능 추가·구조 변경·행동 변경은 반드시 `brainstorming` 스킬(`obra/superpowers`)을 먼저 적용한다. 설계 문서 승인 전까지 제품 코드·스캐폴딩·의존성 설치 금지.
2. **UI/UX 디자인 최우선 (`ui-ux-pro-max`)**: 모든 화면 설계·레이아웃·컴포넌트·스타일·접근성·반응형 작업은 `ui-ux-pro-max` 스킬(`nextlevelbuilder/ui-ux-pro-max-skill`)을 최우선으로 로드·적용한다(§6 규약 준수).
3. **계획·구현·검증**: 설계 승인 직후 `writing-plans`로 실행 계획 작성 → 단계별 구현 + TDD(`test-driven-development`) → `verification-before-completion` 통과 후에만 완료 보고.
4. **종료 기록**: 작업 종료 시 요구사항 ID, 변경 파일/마이그레이션, API/화면 영향, 보안 영향, 테스트 명령·결과, 남은 이슈를 기록.

---

## 3. 브랜드·범위 절대 규칙 (위반 금지)

1. **텍스트형 브랜드 고정**: `세무회계 혜윰` / `HEYUM TAX & ACCOUNTING` (일반 문장 `Heyum`, 패키지·식별자 `heyum`).
2. **로고·파비콘 전면 미사용**: 헤더·푸터·인증 화면에 브랜드 이미지 없음. `favicon.ico`, `app/icon.*`, `<link rel="icon">` 추가 금지.
3. **글로벌 헤더**: 8개 메뉴 순서 고정 (`홈 → 세무 서비스 → 세무정보 → 온라인상담 → 상담사례 → 세무일정 → 전문가 소개 → 마이페이지`), 우측 계정·한영 전환·상담 신청 CTA. 최대 폭 `1680px`, 한 줄 배치(줄바꿈 금지, 좁은 화면 가로 스크롤 + 메가메뉴 클리핑 방지).
4. **제외 기능 (구현 금지)**: AI 세무사(`index.html`의 `chatPage` 이식 금지), 자동 세액 계산기(준비 안내+상담 CTA만 제공), 결제, 세무신고 대행 자동화, 홈택스 직접 연계.
5. **프로토타입 로직 이식 금지**: `localStorage` 기반 회원·비회원·상담·관리자 로직 및 가상 상담 데이터 운영 DB 이관 금지.
6. **자산 유지**: 8개 세무 분야, 9개 세무 서비스, 8종 세목 모션 SVG, 8종 상담사례 일러스트 SVG 유지. 외부 Pexels 사진은 상용 전 사용권 확인 후 자체 호스팅(`public/images/`).

---

## 4. 기술 스택 및 코드 규약 (Option C)

| 영역 | 기준 |
|---|---|
| 런타임·언어 | Node.js 24 LTS, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) |
| 프레임워크 | Next.js App Router (`output: 'standalone'`, `reactStrictMode: true`) |
| 렌더링 | Server Components 기본. `'use client'`는 인터랙티브 leaf 노드에만 제한. |
| API·검증 | `/api/v1/**` Route Handlers + Zod 스키마 검증. 모든 Server Action/API에서 서버 측 인증·인가 필수. |
| 스타일 | Tailwind CSS v4 (`@theme` 시맨틱 토큰, 컴포넌트 내 Raw Hex·임의 `z-[9999]` 금지, `bg-linear-to-*` 사용). |
| DB·인프라 | Full Docker Compose (`nginx` 역프록시 + `web` Next.js standalone + `worker` + PostgreSQL 16 + `mailpit` SMTP + `minio` S3 비공개 저장소 + `clamav` 스캐너). Drizzle ORM + 버전 관리 SQL 마이그레이션. 파라미터 바인딩 외 문자열 SQL 조합 금지. |
| 테스트 | Vitest(단위·통합·인가) + Playwright(E2E·반응형·키보드 접근성). 테스트 미실행 기능 완료 표기 금지. |

### 모듈 구조 규칙
- `src/app/**`: 라우팅·레이아웃·페이지·Route Handlers (비즈니스 로직·트랜잭션 직접 작성 금지).
- `src/server/**`: 도메인 서비스·리포지토리·인가·암호화·감사로그 (`db`, `auth`, `member`, `guest`, `consultation`, `publication`, `cases`, `content`, `schedule`, `file`, `notification`, `audit`).
- DB 스키마 엔티티와 API 응답 DTO 엄격 분리(해시·암호문·내부 `consult_id` 등 민감 필드 직렬화 차단).

---

## 5. 보안·개인정보·인가 필수 기준

1. **인증**:
   - 회원 가입 필수 6항목(이름·아이디 4~30자·이메일·생년월일[만 14세+]·휴대전화·비밀번호 12~128자 대/소/숫자/특수 각 1+). 비밀번호 확인값 미저장.
   - 비밀번호 해시: **Argon2id** (메모리 ≥19 MiB, 반복 ≥2, 병렬도 ≥1, 계정별 무작위 salt).
   - 이메일 OTP: 6자리 CSPRNG, 5분 만료, 5회 실패 폐기, 60초 재발송 제한, 목적·대상 바인딩, 서버 HMAC-SHA256 저장. 계정 존재 여부 외부 미노출.
   - 세션: 서버 저장 불투명 토큰 + `HttpOnly`, `Secure`(운영), `SameSite=Lax` 쿠키. 모든 상태 변경 요청 CSRF 방어.
   - 관리자 `/admin/**`: 역할 분리(접수·배정 세무사·검수자·편집자·운영·시스템) + **관리자 MFA 필수**.
2. **객체 수준 인가 (IDOR 차단)**:
   - 매 요청마다 서버 세션 컨텍스트로 소유자·배정·역할 검증. 요청 본문의 `memberId`/`authorId`/`role` 신뢰 금지.
   - 비회원 세션은 인증된 **단일 접수번호** 범위로 엄격 제한(공개 요청·사례 전환 강제 거부).
   - 담당자 변경 시 이전 담당자의 상담·첨부 열람 권한 즉시 회수.
3. **공개·원문 격리**:
   - 공개 상담과 상담사례는 `consult_message` 원문 직접 조회 금지. 승인된 `content_revision` + `content_release`만 노출.
   - 동의 철회·공개 철회 시 즉시 노출 차단 및 캐시 태그 무효화.
4. **개인정보·파일·로그**:
   - `mobile_cipher`, `email_cipher` AES-256-GCM 암호화(키는 환경변수 외부 관리). 주민번호·계좌번호 입력 금지 안내.
   - 첨부파일: 확장자·MIME·매직바이트(시그니처)·크기 검사 + 악성코드 스캔 통과 전 다운로드 금지 + 공개 정적 경로와 저장소 완전 분리.
   - 로그·Git·오류 응답·테스트 픽스처에 평문 비밀번호·OTP·세무 원문·개인정보·비밀키 금지.
5. **무결성·동시성**:
   - `consultation` 회원/비회원 XOR `CHECK`, 활성 배정 부분 유니크 인덱스, `version` 낙관적 잠금(`409`), 등록 `Idempotency-Key`.
   - 상담·메시지·상태이력·알림 Outbox는 단일 DB 트랜잭션.

---

## 6. UI/UX 디자인 규약 (`ui-ux-pro-max`)

1. **브랜드 팔레트 토큰 (`@theme`)**: Navy `#18354a`, Teal `#23677c`, Mint `#dcece7`, Surface `#f6f8f8`, Line `#dce5e8`, Muted `#61717b`. 모든 텍스트·상태색 명암비 **WCAG AA ≥ 4.5:1** 준수(색상만으로 상태 전달 금지 → 아이콘+라벨 병행).
2. **접근성 (CRITICAL)**:
   - 모든 인터랙티브 요소 `focus-visible` 링(2–4px), Sticky 헤더에 포커스 가려짐 금지(`scroll-margin-top`), Skip-to-content 링크, 순차 헤딩(`h1→h6`).
   - 메가메뉴·모달: 키보드 탐색, 포커스 트랩, `Escape` 닫기, 닫힘 시 트리거 포커스 복귀.
   - 비밀번호·확인·OTP 필드 붙여넣기 및 비밀번호 관리자 허용(`allow-paste`).
   - `prefers-reduced-motion` 존중(`motion-reduce:*`).
3. **터치·폼 UX**:
   - 모바일 터치 타깃 최소 `44×44px`(`min-h-11`), 간격 ≥8px.
   - 모든 입력 visible `<label htmlFor>`, `blur` 시 인라인 검증 + 오류 수정 시 즉시 해제 + 제출 실패 시 상단 포커스 에러 요약 + 입력값 유지.
   - 제출 버튼 사전 비활성화 금지 → 요청 중(`disabled` + `aria-busy`)만 차단 + `Idempotency-Key` 전송.
4. **성능·레이아웃**:
   - 이미지 `next/image` + 명시적 비율/크기(CLS < 0.1), `next/font` 폰트 로딩, SVG 명시적 `width`/`height`.
   - 본문 16px 이상, `leading-relaxed`, 긴 토큰 `min-w-0` + `wrap-anywhere`.
   - 공개 페이지는 여유로운 간격(low/mid density), 관리자 콘솔(`/admin/**`)은 고밀도 App Shell 레이아웃(사이드바+테이블, 블러 효과 배제).
5. **한영 전환 (`ko`/`en`)**:
   - UI 문구·공개 콘텐츠 모두 언어별 승인본 기준 표시. 미검수 번역 자동 게시 금지. 사용자가 작성한 상담 원문은 자동 번역하지 않고 원문 유지.
