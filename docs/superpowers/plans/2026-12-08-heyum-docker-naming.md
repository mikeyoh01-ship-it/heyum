# Heyum Docker 이름 정리

승인된 배포 구성은 Nginx, Next.js, 워커, PostgreSQL, Mailpit, 비공개 저장소, ClamAV를 별도 서비스로 운영한다.

- Compose 프로젝트와 볼륨 키를 유지해 기존 데이터에 연결한다.
- 컨테이너와 이미지에 `heyum-` 접두사를 붙인다. 앱과 워커는 `heyum-app:local`을 공유하며, 지원 서비스는 기존 업스트림 이미지를 기반으로 한다.
- Compose 설정에서 서비스 7개와 이름, 이미지 공유를 확인한다. 재기동 후 컨테이너 상태, 볼륨 연결, 앱 상태 API를 확인한다.

## 적용 기록

- 범위는 Docker 배포 구성이다. DB 마이그레이션, API·화면 코드, 보안 정책 변경은 없다.
- Windows 예약 포트 때문에 로컬 `.env`에서 웹과 Mailpit UI를 각각 `18080`, `18025`로 지정했다.
- `docker compose config`, 이미지 빌드, `docker compose up --wait`, `npm run test:unit`을 확인했다. 단위 테스트 42개 통과, 웹 상태 API의 DB 확인 성공, Mailpit HTTP 200을 확인했다.
- 기존 PostgreSQL·RustFS·ClamAV 볼륨 마운트와 앱·워커 이미지 ID 일치를 확인했다.
