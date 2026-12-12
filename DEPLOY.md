# ERP 개발과 배포

운영 전환 목표 주소는 `https://erp.mightyblessing.com`이다. AWS 전환 전까지 기존 운영 서비스는 기존 배포본을 사용한다.

## 개발 검증

Node 24, npm, Docker, bash, curl, jq를 준비하고 저장소 루트에서 `./scripts/verify`를 실행한다. 임시 PostgreSQL·MinIO 컨테이너는 임의의 루프백 포트에서만 열리고 종료 시 제거된다. 팀원 요청부터 배포까지의 작업 방식은 [AI 작업 지침](AGENTS.md)에 있다.

로컬 이미지는 `docker build -t mb-erp:local .`로 만들고, 호스트와 같은 아키텍처를 지정해 `ERP_PLATFORM=linux/amd64 ./scripts/test-image mb-erp:local`로 제한된 컨테이너의 기동, 버전, 신·구 웹 및 자원 상한을 검사한다. ARM 이미지에는 `linux/arm64`를 지정한다.

## 최초 AWS 준비

- ERP 전용 PostgreSQL 데이터베이스를 만들고 마이그레이션 계정만 해당 스키마의 DDL을 실행하도록 한다. 실행 계정에는 ERP 스키마 USAGE와 업무 테이블 DML·시퀀스 사용 권한을 준다. 실행 계정의 DB 연결 수·statement timeout과 웹/작업자의 풀 총합을 피크 측정에 맞춘다. GrapeTree 테이블 접근이 차단됐는지 검증한다. TLS 검증용 RDS CA를 Node trust store에 연결한다.
- ERP 전용 비공개 S3 버킷과 ECR 저장소를 만든다. 이관 계정에는 대상 버킷 목록 조회 권한도 부여한다. 런타임은 ERP 버킷의 파일 읽기·쓰기·삭제 범위만 갖는다. 공유 호스트의 IMDS와 Docker 소켓, 다른 서비스 볼륨에 컨테이너가 접근할 수 없도록 호스트에서 확인한다. ERP 런타임에는 별도 IAM 자격을 주입한다.
- 호스트의 root 소유 `/etc/mb-erp/`에 `deploy/compose.yml`과 `deploy/release.sh`를 설치한다. `runtime.env`와 `migrate.env`는 각각 역할에 맞는 DB URL을 갖는 0600 파일이다. 런타임 설정은 아래 표를 따른다.
- `limits.env`에는 셸에서 읽을 수 있는 형식으로 `AWS_REGION`, `ERP_REPOSITORY`, `ERP_CPUS`, `ERP_MEMORY`, `ERP_WORKER_CPUS`, `ERP_WORKER_MEMORY`, `ERP_BLUE_PORT`, `ERP_GREEN_PORT`, `ERP_MIN_FREE_MB`를 둔다. 두 버전이 겹칠 때와 이관 컨테이너가 뜰 때를 포함해 정한다. 파일 경로·포트·자원 한도는 배포 이미지에서 변경할 수 없어야 한다.
- 호스트에 Docker Compose v2, AWS CLI, bash, flock, curl, jq와 Nginx가 필요하다. `deploy/nginx.conf.example`를 ERP 전용 가상 호스트에 적용하고 TLS 인증서를 연결한다. 최초 upstream 파일에는 `server 127.0.0.1:1 down;` 한 줄을 둔다. 다른 서비스의 upstream을 수정하지 않는다.
- `deploy/ssm-document.yml`을 고정 SSM 문서로 등록한다. GitHub OIDC 배포 역할의 신뢰 조건은 이 저장소의 `production` 환경으로, GitHub 환경의 배포 가능 브랜치는 `main`으로 한정한다. 해당 역할에 ERP ECR 및 지정 호스트·SSM 문서의 실행·상태 확인 권한을 준다.
- GitHub 저장소 변수는 `ERP_AWS_REGION`, `ERP_PLATFORM`, `ERP_ECR_REPOSITORY`, `ERP_INSTANCE_ID`, `ERP_DEPLOY_ROLE`, `ERP_SSM_DOCUMENT`다. `main`에는 PR 필수, 승인 0명, 필수 검사 `verify`를 설정한다. `ERP_PRODUCTION_ENABLED`는 전환 승인과 검증이 끝났을 때만 저장소 변수로 `true`를 지정한다.

| 런타임 변수 | 값 |
|---|---|
| APP_ORIGIN, APP_BASE_URL | 운영 시 `https://erp.mightyblessing.com`. Google에 `/api/auth/google/callback`을 등록한다. |
| DATABASE_URL, DB_POOL_SIZE | ERP 역할 전용 PostgreSQL 연결 정보 및 서비스별 최대 연결 수 |
| AUTH_SECRET | 임의 생성한 32자 이상 비밀값 |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Google OAuth 클라이언트 |
| SMTP_URL, MAIL_FROM | 이메일 링크·인증 코드 발송용 SMTP와 인증된 발신 주소 |
| EVIDENCE_BUCKET, AWS_REGION | 증빙 버킷과 리전. S3_ENDPOINT는 로컬 S3 호환 테스트용이다. |
| SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET, SLACK_WEBHOOK_URL, SLACK_WEBHOOK_MONEY | Slack 앱 자격과 알림 채널. 마지막 항목은 선택이다. 슬래시 명령과 이벤트 URL은 `/api/slack/events`다. |
| MCP_TOKENS | 사용자별 토큰과 기존 명부 메일의 매핑. 클라이언트는 `/api/mcp`에 Bearer 인증으로 연결한다. |

## 이관과 검증

쓰기 동결, 이관 시점, 전환 중 Slack 이벤트 보관, OAuth·도메인·메일 링크 변경은 [전환 계획서](docs/aws-migration-plan.md)를 따른다. 명부·문서·파일이 들어 있는 스냅샷 디렉터리는 저장소 밖의 접근 제한된 암호화 볼륨을 사용한다. Slack 웹후크는 별도 런타임 비밀값으로 등록한다.

1. 기존 소스의 읽기 전용 DB 연결 `SOURCE_DATABASE_URL`, Storage 주소 `SOURCE_STORAGE_ORIGIN`, 서버 전용 읽기 자격 `SOURCE_STORAGE_KEY`를 설정한다. `node server/transfer.ts export /private/path/to/new-snapshot`은 새 디렉터리에 JSON과 체크섬별 파일을 기록한다.
2. `node server/transfer.ts preview /private/path/to/new-snapshot`으로 수량·파일·참조를 검사한다. 대상 DB에 `node server/index.ts migrate`로 스키마를 준비한다.
3. 대상 ERP DB·버킷 자격으로 `node server/transfer.ts apply /private/path/to/new-snapshot`을 실행한다. 동일한 자료는 다시 실행할 수 있다. 기존 대상 행이 다르면 중단한다. `verify` 모드로 행·파일 원본·소유자를 다시 대조한다.
4. 독립된 복구 DB와 비공개 버킷에 동일한 스냅샷을 복원해 비교한다. 원 단위 금액과 결재 이력을 확인하고 신·구 화면에서 기존 문서·직인·증빙을 열어 본다. 실사용자 데이터로 자동화 검사를 실행하거나 로그에 원문을 남기지 않는다.

## 전환과 복구

ERP 변경을 처음 병합하기 전에 기존 Vercel 운영이 마지막 정상 버전에 고정됐는지 확인한다. 최초 설치 시 upstream이 비어 있거나 down이면 호스트의 127.0.0.1에서 ERP 도메인과 실제 인증서로 HTTPS 응답을 검증한다. 이때 작업자가 시작되므로 기존 예약 작업과 Slack 입력을 먼저 중지한다. DNS 연결 후 외부에서 `https://erp.mightyblessing.com/api/health`의 release가 배포 SHA와 같은지 확인한 뒤 쓰기를 개방한다. 이후 자동배포는 공개 DNS 경로로 검증한다. 최초 전환 검수에서는 검토된 digest를 호스트에 배포하고 새 도메인의 인증·쿠키·링크·MCP·예약을 확인한다. 운영 쓰기와 스케줄러를 새 ERP 한 곳에만 허용한다.

운영 활성화 후에는 `main` 병합이 배포를 시작한다. GitHub 실패 로그와 `/api/health`의 `release`를 함께 확인한다. `/etc/mb-erp/releases.log`의 이전 정상 SHA와 digest로 GitHub의 ERP release 수동 실행을 선택하면 그 이미지를 다시 적용한다. 앱 복구 시 현재 RDS와 파일을 유지한다. DB 복구가 필요하면 별도 RDS 복구 인스턴스에서 ERP 데이터만 회수한다. 큰 스키마 삭제는 구 이미지의 복구 기간 이후에 시행한다.
