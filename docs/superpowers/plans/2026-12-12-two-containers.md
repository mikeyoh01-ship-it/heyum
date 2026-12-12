# HEYUM Docker Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for this plan.

**Goal** ADR-002에 따라 Docker 컨테이너를 2개로 줄인다.

**Architecture** Compose web에서 프로세스 종료를 감시하고 db를 독립 배포한다.

**Tech Stack** Docker Compose, nginx, Node 24, PostgreSQL 16, Mailpit, RustFS, ClamAV.

- [x] tests/docker/compose.test.mjs에서 기존 서비스 수 및 볼륨 이름 불일치를 재현했다.
- [x] Dockerfile, docker/nginx/default.conf, docker/runtime/* 및 docker-compose.yml을 통합했다.
- [x] docker compose up 후 웹, DB, 워커, 메일, 파일 저장 및 검사와 볼륨을 확인했다.
- [x] 혜윰 전용 구형 이미지 삭제 후 docker compose ps와 이미지 목록을 확인했다.

## ADR-002 실행 기록

- 재기동은 프로젝트 루트에서 `docker compose up -d --build`로 실행한다. 프로젝트명 huyum을 변경하거나 볼륨을 삭제하면 기존 데이터가 연결되지 않는다.
- 이 PC에서 호스트 1025 바인딩이 거부되어 로컬 .env의 SMTP_PORT를 11025로 변경했다. 컨테이너 내부에서는 1025를 사용한다. Mailpit UI는 localhost:18025이며 RustFS 관리 콘솔은 비활성화했다.
- UI·API 및 DB 마이그레이션 변경 없음. 각 서비스는 별도 권한으로 실행하며 웹 이외 포트는 루프백에 바인딩한다. 통합 컨테이너를 재시작하면 보조 프로그램도 함께 재시작된다.
- `node --test tests/docker/compose.test.mjs` 2개 통과, `npm run test:unit` 42개 통과. `docker compose build web` 성공. 전체 통합 및 E2E 테스트는 실행하지 않았다.
- `docker compose ps -a`에서 web·db healthy, `docker top heyum-app`에서 워커와 보조 프로세스를 확인했다. 홈 HTTP 200, /api/v1/health DB ok, SMTP verify, ClamAV CLEAN, RustFS 임시 객체 쓰기·읽기·삭제 통과.
- heyum-nginx, heyum-mailpit, heyum-storage, heyum-clamav 이미지를 삭제했다. 기존 볼륨 3개와 빌드용 원본 이미지, 다른 프로젝트 이미지는 보존했다.
- 기존 npm 의존성 감사 결과 10건(중간 5, 높음 3, 심각 2)은 별도 검토가 필요하다.
