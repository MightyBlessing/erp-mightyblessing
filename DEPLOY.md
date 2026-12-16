# ERP 개발과 배포

운영 전환 목표 주소는 `https://erp.mightyblessing.com`이다. AWS 전환 전까지 기존 운영 서비스는 기존 배포본을 사용한다.

## 6단계 외부 연동 선택

[팀원용 외부 연동 가이드](docs/external-integrations.md)를 참고한다. 최초 운영에는 이메일 또는 Google 중 한 가지 이상의 로그인 수단과 기존 DB·세션·증빙 설정이 필요하다. Slack과 MCP는 나중에 켤 수 있다. 이때까지 ERP 내부 알림과 직접 증빙 등록을 사용한다.

교체 전 최신 `deploy/check-settings.py`를 ERP 전용 호스트에 설치하고 `sudo python3 /etc/mb-erp/check-settings.py /etc/mb-erp`를 실행한다. 웹과 워커는 로그인 수단이 없거나 연동 설정 조합이 잘못되면 기동을 거부한다. 초기화와 이관용 프로세스에는 로그인 자격을 전달하지 않는다. 서버의 설정 검사는 외부 계정의 정상 작동을 보장하지 않는다.

## 개발 검증

Node 24, npm, Python 3, Docker Compose v2, bash, curl, jq를 준비하고 저장소 루트에서 `./scripts/verify`를 실행한다. 임시 PostgreSQL·MinIO 컨테이너는 임의의 루프백 포트에서만 열리고 종료 시 제거된다. 팀원 요청부터 배포까지의 작업 방식은 [AI 작업 지침](AGENTS.md)에 있다.

로컬 이미지는 `docker build -t mb-erp:local .`로 만들고, 호스트와 같은 아키텍처를 지정해 `ERP_PLATFORM=linux/amd64 ./scripts/test-image mb-erp:local`로 제한된 컨테이너의 기동, 버전, React 앱 및 자원 상한을 검사한다. ARM 이미지에는 `linux/arm64`를 지정한다. `./scripts/verify`는 회귀 검사와 짧은 부하 검사를 수행한다. 장시간 시험은 아래 명령으로 별도 실행한다.

```bash
export ERP_PLATFORM=linux/arm64
docker build --platform "$ERP_PLATFORM" -t mb-erp:local .
./scripts/test-cutover mb-erp:local
ERP_LOAD_SECONDS=7200 ./scripts/test-image mb-erp:local
./scripts/test-shared mb-erp:local
```

교체 시험은 임시 Compose 프로젝트에서 외부 레지스트리, 호스트 용량 검사, TLS 경로를 모의 처리한다. 공유 부하는 같은 두 CPU에서 가상 이웃 서비스의 5분 6,913건과 13,826건을 단독·ERP 동시 조건으로 세 차례씩 비교한다. 실제 GrapeTree와 운영 RDS의 응답 보장은 별도 검증 대상이다.

## 5단계 병합 후 운영 전 점검

- 웹은 React 앱 하나만 배포한다. 기존 `/old/` 주소는 루트로 이동하며 `#settle/행사ID` 같은 기존 링크는 현재 경로로 변환한다. 첫 교체 전에 서버의 ERP 전용 `release.sh`를 저장소 버전으로 맞춘다. 이전 검사기는 삭제된 구형 웹 파일도 검사한다.
- 원본 대조 시 상신 시각이 있는 자료와 없는 자료를 나눠 확인한다. 서버 회차가 있으면 해당 회차만 사용하고, 회차가 없는 자료는 마지막 상신부터 센다. 상신 기록이 없는 기존 자료는 승인 기록을 유지한다.
- 결재 중 작성자·회계·관리자가 금액 또는 팀원 정보를 수정하면 새 회차로 회계 검토를 시작한다. 장소 등 일반 수정은 이력만 남긴다. 지급 완료 후 정산 금액은 수정할 수 없다.
- 문서번호는 한국 시간 기준 최종 승인 시 서버에서 직렬 발급한다. 기존 번호는 유지한다. 전환 전 기존 번호 중복을 점검하고 이전 서비스의 쓰기를 중지한 후 신규 발급을 연다.

## 최초 AWS 준비

- ERP 전용 PostgreSQL 데이터베이스를 만들고 마이그레이션 계정만 해당 스키마의 DDL을 실행하도록 한다. 실행 계정에는 ERP 스키마 USAGE와 업무 테이블 DML·시퀀스 사용 권한을 준다. ERP 실행 역할의 CONNECTION LIMIT은 5로 지정한다. 웹 풀 3개, 실시간 LISTEN 1개, 워커 풀 1개다. 쿼리 제한 10초와 연결 대기 5초를 확인한다. GrapeTree 테이블 접근이 차단됐는지 검증한다. TLS 검증용 RDS CA를 Node trust store에 연결한다.
- ERP 전용 비공개 S3 버킷과 ECR 저장소를 만든다. 이관 계정에는 대상 버킷 목록 조회 권한도 부여한다. 런타임은 ERP 버킷의 파일 읽기·쓰기·삭제 범위만 갖는다. 공유 호스트의 IMDS와 Docker 소켓, 다른 서비스 볼륨에 컨테이너가 접근할 수 없도록 호스트에서 확인한다. ERP 런타임에는 별도 IAM 자격을 주입한다.
- 호스트의 root 소유 `/etc/mb-erp/`에 `deploy/compose.yml`, `deploy/capacity.py`, `deploy/release.sh`를 설치한다. `runtime.env`와 `migrate.env`는 각각 역할에 맞는 DB URL을 갖는 0600 파일이다. 런타임 설정은 아래 표를 따른다.
- root만 수정 가능한 `limits.env`에는 `AWS_REGION`, `ERP_REPOSITORY`를 둔다. Docker 데이터 경로가 다르면 `ERP_DOCKER_ROOT`를 지정한다. 다운로드·해제 여유분 `ERP_PULL_RESERVE_MIB`는 기본 2048이며 실제 릴리스 크기에 맞춰 올린다. 추가로 4096 MiB를 남긴다. 2 vCPU 프론트에서 논리 CPU 1번이 사용 가능한지 확인한다. ERP는 해당 CPU에 묶이고 CPU shares는 128이다. 웹 0.3 CPU·256 MiB, 워커 0.1 CPU·128 MiB 한도는 호스트 스크립트가 지정한다.
- 호스트에 Linux cgroup v2, Python 3, Docker Compose v2, AWS CLI, bash, flock, curl, jq와 Nginx가 필요하다. `deploy/nginx.conf.example`를 ERP 전용 가상 호스트에 적용하고 기존 ALB에서 TLS를 종료한다. ERP_ALB_DNS에 해당 ALB 호스트명을 지정한다. 로컬 4101 포트와 `mb-erp` 프로젝트가 비어 있는지 확인한다. nginx가 점검 파일 경로를 확인할 수 있도록 디렉터리 탐색 권한을 부여하고 비밀 파일은 0600으로 유지한다. 다른 서비스의 upstream을 수정하지 않는다.
- 호스트 디렉터리에 `hold` 파일이 있으면 신규 배포를 막는다. `blackouts`는 행사별로 시작과 종료 시각을 공백으로 구분한 Unix 초 단위 한 줄씩 기록한다. 운영자가 행사·문자 발송 일정을 등록한다. 시작 4분 전부터 배포가 차단된다. 차단 사유가 해소된 뒤 해당 버전을 다시 배포한다.
- 내려받기 전후 각각 60초 동안 5초마다 검사한다. 평균 CPU 60% 이상, 가용 메모리 384 MiB 미만, ERP 회수 가능 메모리를 더해 768 MiB 미만이면 중지 전에 취소한다. 정지 후에는 실제 768 MiB를 다시 요구한다. 구·신 버전을 겹쳐 올리지 않는다.

- `deploy/ssm-document.yml`을 고정 SSM 문서로 등록한다. GitHub OIDC 배포 역할의 신뢰 조건은 이 저장소의 `production` 환경으로, GitHub 환경의 배포 가능 브랜치는 `main`으로 한정한다. 해당 역할에 ERP ECR 및 지정 호스트·SSM 문서의 실행·상태 확인 권한을 준다.
- GitHub production 환경 변수는 `ERP_AWS_REGION`, `ERP_PLATFORM`, `ERP_ECR_REPOSITORY`, `ERP_INSTANCE_ID`, `ERP_DEPLOY_ROLE`, `ERP_SSM_DOCUMENT`다. `main`에는 PR 필수, 승인 0명, 필수 검사 `verify`를 설정한다. `ERP_PRODUCTION_ENABLED`는 전환 승인과 검증이 끝났을 때만 저장소 변수로 `true`를 지정한다.

| 런타임 변수 | 값 |
|---|---|
| APP_ORIGIN, APP_BASE_URL | 운영 시 `https://erp.mightyblessing.com`. Google 사용 시 `/api/auth/google/callback`을 등록한다. |
| DATABASE_URL, DB_POOL_SIZE | ERP 역할 전용 PostgreSQL 연결 정보 및 서비스별 최대 연결 수 |
| AUTH_SECRET | 임의 생성한 32자 이상 비밀값 |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Google 로그인 선택 시 두 값 모두 필요 |
| SMTP_URL, MAIL_FROM | 메일 로그인 선택 시 SMTP와 인증된 발신 주소 모두 필요 |
| EVIDENCE_BUCKET, AWS_REGION | 증빙 버킷과 리전. S3_ENDPOINT는 로컬 S3 호환 테스트용이다. |
| SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET, SLACK_WEBHOOK_URL, SLACK_WEBHOOK_MONEY, SLACK_WEBHOOK_DOC | Slack 앱 자격과 알림 채널. 금액·전자결재 전용 채널은 선택이며 미설정 시 기본 채널을 사용한다. 슬래시 명령과 이벤트 URL은 `/api/slack/events`다. |
| SLACK_SCHEDULE_ENABLED | 기본 꺼짐. `true`일 때만 기본 웹후크로 일일 요약, 봇으로 결재 독촉을 예약한다. |
| MCP_TOKENS | 선택. 사용자별 토큰과 기존 명부 메일의 매핑. 클라이언트는 `/api/mcp`에 Bearer 인증으로 연결한다. |

## 이관과 검증

쓰기 동결, 이관 시점, 전환 중 Slack 이벤트 보관, OAuth·도메인·메일 링크 변경은 [전환 계획서](docs/aws-migration-plan.md)를 따른다. 명부·문서·파일이 들어 있는 스냅샷 디렉터리는 저장소 밖의 접근 제한된 암호화 볼륨을 사용한다. Slack 웹후크는 별도 런타임 비밀값으로 등록한다.

1. 기존 소스의 읽기 전용 DB 연결 `SOURCE_DATABASE_URL`, Storage 주소 `SOURCE_STORAGE_ORIGIN`, 서버 전용 읽기 자격 `SOURCE_STORAGE_KEY`를 설정한다. `node server/transfer.ts export /private/path/to/new-snapshot`은 새 디렉터리에 JSON과 체크섬별 파일을 기록한다.
2. `node server/transfer.ts preview /private/path/to/new-snapshot`으로 수량·파일·참조를 검사한다. 대상 DB에 `node server/index.ts migrate`로 스키마를 준비한다.
3. 대상 ERP DB·버킷 자격으로 `node server/transfer.ts apply /private/path/to/new-snapshot`을 실행한다. 동일한 자료는 다시 실행할 수 있다. 기존 대상 행이 다르면 중단한다. `verify` 모드로 행·파일 원본·소유자를 다시 대조한다.
4. 독립된 복구 DB와 비공개 버킷에 동일한 스냅샷을 복원해 비교한다. 원 단위 금액과 결재 이력을 확인하고 신·구 화면에서 기존 문서·직인·증빙을 열어 본다. 실사용자 데이터로 자동화 검사를 실행하거나 로그에 원문을 남기지 않는다.

## 전환과 복구

ERP 변경을 처음 병합하기 전에 기존 Vercel 운영이 마지막 정상 버전에 고정됐는지 확인한다. 최초 설치는 `bootstrap`과 `control/paused`를 유지하고 워커가 DB 연결만 검사한다. 호스트에서 ERP_ALB_DNS를 통해 ERP 도메인의 TLS와 배포 SHA를 확인한다. DNS 전환 후 외부 `/api/health`가 대상 SHA 및 `paused=true`를 반환하는지 확인한다. 원본 대조, 이전 쓰기·예약 중단, 새 연동 검수와 전환 승인을 마친 뒤 운영자가 두 파일을 해제한다. 외부에서 `paused=false`와 로그인·증빙·활성화한 연동을 확인한 뒤 자동배포를 활성화한다.

일상 배포에서는 진행 중 작업이 30초 안에 끝나지 않으면 교체를 보류한다. `current`에는 정상 digest와 SHA가 기록된다. `switching`이 남은 경우 다음 실행은 복구부터 시도하고 실패 상태로 종료한다. 복구 이미지가 없거나 자원이 모자라면 점검 상태를 유지한다. 최초 설치 실패로 직전 버전이 없으면 원인을 해소하고 ERP 컨테이너 정지와 쓰기 미개방을 확인한 뒤 운영자가 `switching`을 해제하고 재시도한다. 공용 DB나 Docker 전체를 초기화하지 않는다.

운영 활성화 후에는 `main` 병합이 배포를 시작한다. GitHub 실패 로그와 `/api/health`의 `release`를 함께 확인한다. `/etc/mb-erp/releases.log`의 이전 정상 SHA와 digest로 GitHub의 ERP release 수동 실행을 선택하면 그 이미지를 다시 적용한다. 앱 복구 시 현재 RDS와 파일을 유지한다. DB 복구가 필요하면 별도 RDS 복구 인스턴스에서 ERP 데이터만 회수한다. 큰 스키마 삭제는 구 이미지의 복구 기간 이후에 시행한다.

## 2026-12-13 AWS 준비 기록

- 서울 리전에 ERP 전용 비공개 S3 버킷을 만들고 공개 차단 4개와 SSE-S3를 확인했다. `_provision/`은 인프라 템플릿 전용으로 구분한다. 런타임에 이 경로의 읽기·쓰기 권한을 부여하지 않는다. 실제 증빙은 아직 이관하지 않았다.
- [기본 스택](deploy/foundation.yml) `mb-erp-foundation`은 CREATE_COMPLETE 상태다. ECR 태그는 변경할 수 없고 최근 태그 이미지 세 개를 유지한다. 태그 없는 이미지는 하루 뒤부터 만료 대상이다. 임시 AWS CLI 인증으로 ARM64 시험 이미지 2개를 올린 뒤 로그아웃했다. 기존 배포 계정의 권한은 변경하지 않았다.
- [연결 설정](deploy/access.yml) `mb-erp-access`는 CREATE_COMPLETE 상태다. 기존 RDS 인바운드를 유지하고 FE 보안 그룹에서 TCP 5432를 허용했다. FE에서 RDS 호스트명과 인증서 체인을 검증했다. 이 규칙은 FE 전체에 적용된다. DB별 권한 검증 전까지 ERP 로그인을 열지 않는다.
- FE에 `mb-erp-host`를 연결하고 ERP ECR 조회와 SSM 온라인 상태를 확인했다. 전용 문서로 시험한 명령은 `ERP deployment blocked: operator hold`로 중단됐다. GitHub 역할은 `AllowRelease=false`다.
- FE의 `/etc/mb-erp`에 Compose, 배포 스크립트, 용량 검사기, 전용 AWS CLI, limits.env와 공개 RDS CA를 설치했다. ERP 도메인의 ACM 인증서는 발급됐고 인증용 CNAME만 추가했다. ALB와 활성 nginx 및 서비스 DNS는 그대로다. 비활성 nginx 설정의 문법 검사를 통과했다.
- GitHub `production` 환경은 main만 허용하고 대상 변수 6개를 등록했다. 저장소 변수 `ERP_PRODUCTION_ENABLED=false`. `ERP main PR and verify`는 승인 0명, 최신 상태와 verify 성공 필수, 강제 푸시·삭제 차단으로 준비했다. 기존 main에는 검사 워크플로가 없어 규칙을 아직 활성화하지 않았다. 첫 검사가 실제로 등록되고 기존 Vercel 보호 조치가 끝난 후 적용한다.
- 로컬 `./scripts/verify` 332건 통과. ALB 연결을 모의한 교체 시험은 9초, 오류 후 복구는 21초였다. `./scripts/test-db-isolation`으로 임시 PostgreSQL 17에서 역할 잠금, 중복 생성 방지, 업무 쓰기, DDL과 결재 이력 삭제 차단을 확인했다.
- EC2 격리 시험은 외부 통신 없는 Docker 네트워크와 임시 PostgreSQL 17을 사용했다. 웹 또는 워커와 DB를 합쳐 CPU 0.4개·384 MiB 이내에서 순차 실행했다. 신·구 웹과 헬스 응답 200, 미인증 API 401, 연결 실패 후 동일 이미지 재기동, 예시 문서 보존, 워커 heartbeat를 확인했다. 기존 서비스의 시작 시각과 정상 상태가 유지됐고 테스트 리소스는 정리했다. 이후 실제 RDS를 연결한 시험 결과는 아래에 기록했다.
- 월 추가 비용 목표는 5천 원이다. 신규 EC2·RDS·ALB·NAT Gateway는 생성하지 않았다. 보관 이미지 수는 바이트 기준 지출 상한이 아니다. 실제 사용량, 전송량, 공유 자원 초과 과금 및 환율을 운영 개방 전에 다시 확인한다.

### 3-8 공유 서버 통합 시험

- PostgreSQL 17.9에 [최초 생성 SQL](deploy/prepare-erp-db.sql)로 mb_erp와 두 역할을 생성했다. 재생성하지 않는다. 마이그레이션 2개와 [업무 권한](deploy/erp-grants.sql)을 적용했다. 기존 DB 2곳의 권한 카탈로그를 조회한 결과 두 역할 모두 CONNECT가 허용됐지만 일반 업무 테이블·뷰에 대한 직접 DML 및 SELECT 권한은 0건이었다. 기존 DB 권한은 변경하지 않았다. 함수나 향후 PUBLIC 권한 부여까지 차단됨을 보장하지 않는다.
- 전용 실행 계정의 TLS 연결, 예시 문서 쓰기와 롤백, DDL·결재 이력 및 버전 삭제 거부를 확인했다. 종료 시 문서, 명부, Slack 작업은 각 0건이었다. 두 역할 모두 비밀번호 제거와 NOLOGIN을 적용했다. 연결 상한은 마이그레이션 1개, 실행 5개다.
- 비공개 S3에 임시 관리 세션으로 예시 파일 1개를 올려 AES256과 내용 일치를 확인하고 삭제했다. 시험 경로 잔여 객체는 0개다. 앱용 S3 자격 시험은 별도다.
- ECR의 qa-e664664…(sha256:d3b924c6c9a50f9e46700b81fe9027a95a72b4a22f0b214ed37664b08186e28d)와 qa-96fb4bf…(sha256:9d133572754bbd95f2309f7c7dbb569cfc9c30a613911a61e30489a4e2580281)를 사용했다. 두 커밋의 업무 코드는 같다. 실제 FE에서 다운로드 전후 각각 60초 자원 검사를 통과했다.
- 운영 hold를 유지했다. 시험 복사본은 mb-erp-qa 프로젝트, 127.0.0.1:24101, 임시 환경 파일을 사용했다. 자동 재시작을 끄고 미리 받은 이미지를 사용했으며 외부 HTTPS 검사를 루프백으로 대체했다. 새 버전 상태 검사 실패를 주입해 직전 SHA 복귀 34초, 정상 교체 19초를 확인했다. 다운로드와 사전 검사는 시간에서 제외했다. ERP 전용 방화벽 적용 전과 후 각 1회 결과가 같았다. QA 컨테이너, 네트워크, 호스트 시험 이미지 참조와 임시 파일을 정리했다.
- 메타데이터에 대한 TCP 연결이 가능해 전용 브리지 mb-erp0와 [nftables 규칙](deploy/metadata.nft)을 적용했다. IPv4 연결 거부 및 차단 카운터 증가, RDS 접속 유지를 확인했다. 호스트의 IPv6 메타데이터는 비활성 상태였다. GrapeTree 컨테이너 시작 시각은 동일했고 점검 시 HTTP 200이었다.
- 로컬 이관 검사 2건에서 MinIO 연결이 끊겼다. 인프라 조회용 AWS_MAX_ATTEMPTS=1을 해제한 기본 환경에서 Node 24 전체 verify와 test-cutover 재실행에 성공했다.

### 운영 개방 전 남은 준비

1. FE에 설치한 [부팅용 서비스](deploy/mb-erp-metadata.service)는 4단계에서 다음 부팅용으로 등록했다. 재부팅 시 실제 차단 유지는 미확인이다. 공용 서버 재시작은 이번 시험에서 제외했다. 배포 스크립트는 매번 규칙 설치 실패 시 중단한다. QA와 운영에서 같은 브리지 이름을 동시 사용하지 않는다.
2. 권한을 재확인하고 ERP 역할에 새 전용 자격을 발급한다. migrate.env와 runtime.env에 각각 전용 URL(실제 RDS 호스트명, mb_erp, sslmode=verify-full)과 NODE_EXTRA_CA_CERTS=/run/erp-control/rds-ca.pem을 설정한다. 관리 자격은 주입하지 않는다. 새 테이블 도입 시 업무 권한도 검토한다.
3. ERP 전용 S3 런타임 권한과 외부 연동, 실제 자료 이관·독립 복원 대조를 검증한다. GitHub OIDC → SSM → ALB HTTPS 전체 경로는 아직 미검증이다. 전환 승인 전까지 main 병합, 자동배포, 서비스 DNS, 기존 운영 변경을 보류한다.


## 4단계 전환 전 점검

2026-12-13 기준 운영 전환 보류. 원본 집계 SQL에서 두 테이블의 name 필드를 구분하도록 수정한 뒤 Node 24와 Docker에서 332건의 회귀 검사를 통과했다. 기존 사이트와 GrapeTree의 HTTP 200, 원격 main의 Vercel 성공 상태, GitHub 자동배포 false, 서버 hold를 확인했다. 기존 프로세스를 재시작하지 않았다. main 보호 규칙과 AWS 배포 역할은 계속 비활성 상태다.

### 완료한 검증

- [원본 현황 SQL](deploy/source-inventory.sql)은 읽기 전용 트랜잭션에서 5초 제한으로 수량과 누락 참조만 반환한다. 운영과 같은 형식의 로컬 테스트 스키마에서 실행했다. 실제 ERP 원본은 권한 부족으로 조회하지 못했다.
- [복원 시험](scripts/rehearse-restore)은 호스트의 DB·S3 설정을 전달하지 않는다. 포트를 공개하지 않는 내부 Docker 네트워크에 PostgreSQL과 MinIO를 기동하고 메모리 파일시스템을 사용한다. 첫 환경을 삭제하고 두 번째 환경을 새로 만든다. 각 환경에서 미리보기, 적재, 재적재, 원본 대조를 수행한다. 웹과 워커를 실행하지 않는다.
- 합성 명부 1명, Google 연결 1건, 허용 메일 1건, 문서 312건(장부 300건 포함), 증빙 12개(12 MiB)가 두 환경에서 일치했다. 첫 적재 187 ms, 독립 복원 적재 193 ms였다. 자원 생성·내보내기·운영 네트워크는 포함하지 않았다. 이 수치를 운영 중단 시간으로 사용하지 않는다.
- [프록시 시험](scripts/test-erp-proxy)은 FE의 별도 네트워크 네임스페이스에서 비활성 ERP nginx 설정과 로컬 시험 인증서, 모의 백엔드를 사용했다. HTTPS, Host, 전달 프로토콜, 점검 중 503과 Retry-After, 상태 조회, 복귀를 검증했다. 운영 nginx 재적재와 실제 ALB 라우팅은 하지 않았다.
- ERP 메타데이터 차단 서비스는 systemd-analyze verify를 통과했다. systemctl --no-reload enable로 다음 부팅을 위한 링크만 등록했다. 기존 Docker와 ERP 외 방화벽 규칙은 변경하지 않았다.

### 권한 확보 후 재개 순서

1. Supabase 프로젝트 접근이 가능한 읽기 전용 계정으로 현황 SQL을 실행한다. 기존 운영 쓰기·예약은 유지한다. 접근 제한된 암호화 볼륨에 별도 시점 사본과 동일 시점 증빙을 준비한다. 실제 운영에서 일관된 시점을 보장할 수 없으면 차이를 기록하고 최종 대조는 승인 후 쓰기 동결 시에만 한다. 일반 임시 폴더에 운영 원본을 저장하지 않는다.
2. 합성 시험은 `./scripts/rehearse-restore --sample`, 사본은 `./scripts/rehearse-restore /절대경로/스냅샷`으로 실행한다. 저장소 밖의 manifest.json과 objects만 포함한 디렉터리를 사용한다. DB 768 MiB, 증빙 1024 MiB의 임시 파일시스템 한도에 인덱스와 저장소 오버헤드를 고려한다. 규모가 크면 자원을 먼저 재산정한다. DB 및 파일 원본과 별도로 직인·인라인 첨부 렌더링, 지급 이력과 금액도 대조한다.
3. [ERP 전용 S3 권한안](deploy/evidence-policy.json)은 아직 적용하지 않았다. 런타임에 전용 자격만 연결하고 _provision/ 경로 거부를 검증한다. 별도 이관 계정은 ListBucket과 증빙 읽기·생성 권한이 필요하다. 원본이나 계정 키를 저장소, GitHub 출력, 채팅에 남기지 않는다.
4. 서버의 root 전용 파일을 준비한 뒤 `sudo python3 deploy/check-settings.py /etc/mb-erp`로 파일 권한과 필수 설정을 점검한다. 단순 KEY=value 형식을 사용한다. 이 검사는 값의 유효성이나 서비스 접근을 보증하지 않는다. 현재 runtime.env와 migrate.env는 미등록이다. 선택한 로그인 수단과 S3는 격리된 자격으로 실연동을 검증한다. Slack과 MCP는 담당자가 연결할 때 검증한다. 기존 발송·콜백·예약 설정은 변경하지 않는다.
5. Vercel 팀 접근을 확보해 현재 운영 배포와 자동 교체 방지 절차를 확인한다. 기존 운영과 분리된 GitHub 검증 환경에서 최신 커밋 이미지를 빌드해 OIDC, ECR, SSM, ALB HTTPS를 대조한다. 이전 단계의 QA 이미지는 이번 이관 수정 전 버전이다. 실제 전환 전까지 운영 hold와 GitHub 배포 잠금은 해제하지 않는다.

## 7단계 격리 검증 기록 · 2026-12-16

- 실제 원본 접근과 운영 전환은 보류했다. Supabase 프로젝트 접근이 거부됐고 현재 AWS 계정으로는 RDS·ECR·CloudFormation 현황 조회 권한이 부족했다. 운영 DB·파일 이관이나 호스트 설정 변경은 하지 않았다.
- 읽기 전용 점검 시 기존 ERP와 GrapeTree는 HTTP 200이었다. GitHub 자동배포는 꺼져 있었고 FE의 ERP 배포 잠금이 유지됐다. 검수용 웹과 DB가 가동 중이었다. 60초 관측에서 CPU 평균 0.84%, 가용 메모리 최솟값 931 MiB, 디스크 여유 8,552 MiB였다. 운영 부하 판단에는 전환 직전 재측정이 필요하다.
- ERP S3는 공개 차단 네 항목과 AES256을 확인했다. 준비용 객체 2개만 있었고 버전 관리는 활성화되지 않았다. 운영 증빙 적재 전 별도 원본 복구 수단과 비용을 확인한다.
- 로컬에서 `./scripts/verify` 689건, `./scripts/test-db-isolation`, `./scripts/rehearse-restore --sample`을 통과했다. 두 독립 환경에서 회원·Google 연결·허용 주소 각 1건, 업무 레코드 314건(장부 300건, 문서 12건, 정산·상신 각 1건), 증빙 12개(12 MiB)를 두 번씩 적재했다. 행과 파일 대조 및 입금·출금·이체별 원 단위 합계가 일치했다. 정산 팀원의 준비 업무가 증빙 경로로 잘못 판정되던 문제를 수정하고 중첩 증빙 누락도 시험했다.
- 다음 작업은 권한 확보 후 실제 시점 사본과 증빙을 같은 격리 절차로 대조하는 것이다. FE에 설치된 release.sh는 구형 웹 파일을 검사하며 check-settings.py와 운영 환경 파일은 아직 없다. 실제 교체 전에 최신 파일을 적용하고 ERP 역할·S3 전용 권한·로그인 수단을 검증한다. 이 기록만으로 운영 개방을 결정하지 않는다.

## 8단계 AWS 배포 사전 검증 · 2026-12-16

7단계 이후 임시 AWS 로그인으로 다시 확인했다. Supabase 원본 조회와 운영 전환은 보류했다.

- GitHub production 변수 6개가 AWS 배포 대상과 일치했다. OIDC 신뢰 조건은 이 저장소의 production 환경과 sts.amazonaws.com으로 제한됐다. FE의 SSM 에이전트는 Online, mb-erp-release 문서는 Active(v1)였다. 문서는 digest와 커밋 SHA만 받아 설치된 release.sh를 호출한다.
- GitHub ERP_PRODUCTION_ENABLED=false, CloudFormation AllowRelease=false, IAM ERPReleaseHold 전체 거부, FE hold를 확인했다. FE에서 기존 스크립트를 release.sh.before-47b2c3a로 백업하고 release.sh와 check-settings.py를 설치했다. 설치본을 별도 임시 디렉터리에서 실행하자 hold로 종료 코드 1을 반환했다. 운영 SSM 명령은 보내지 않았다.
- 커밋 `47b2c3a4657e8ffa1331e1b5a13cc232235bde16`으로 빌드한 linux/arm64 이미지를 비공개 mb-erp ECR에 qa-<커밋 SHA>로 등록했다. digest는 `sha256:83fa24a8e1c39110332023165d9a2c51da35005fd8016fc0a825c278add57c90`이다. 로컬에서 digest로 받아 아키텍처와 커밋을 확인했다. FE에서는 /etc/mb-erp/bin/aws로 동일한 manifest를 조회했다. 이 이미지는 검수 전용이다.
- 로컬 test-image에서 증빙 전송과 제한, 동시 결재, MCP를 검증했다. 10초간 요청 50건의 p95는 9.48 ms, DB 연결은 최대 4개였다. 모의 환경 test-cutover에서 교체 9초, 복구 17초를 기록했다. FE 격리 프록시 시험에서 HTTPS, 점검 중 503과 Retry-After, 정상 복귀를 확인했다.
- RDS PostgreSQL 17.9는 사용 가능 상태이며 비공개, 암호화, 백업 보존 7일을 확인했다. 증빙 버킷은 공개 차단 4개와 AES256이 적용됐고 객체 2개가 있었다. 버전 관리는 꺼져 있다.
- erp.mightyblessing.com 인증서는 발급됐으나 연결되지 않았다. 해당 DNS 레코드와 ALB의 명시적 도메인 규칙은 없었다. 운영 nginx 설정을 다시 불러오지 않았다. 검수 웹과 DB는 계속 실행 중이며 기존 ERP와 GrapeTree는 점검 전후 HTTP 200이었다.

### 전환 전 남은 검증

1. 실제 원본의 독립 복원과 증빙 대조, 복구 수단 검증을 재개한다. ERP 전용 RDS 역할과 S3 권한을 검증한다.
2. 설정 검사에서 누락으로 나온 runtime.env와 migrate.env를 준비하고 로그인 수단 한 가지 이상을 실검증한다.
3. 기존 Vercel 배포 고정과 GitHub 필수 검사 적용을 확인한다. 별도 검증 환경에서 GitHub OIDC 발급부터 ECR, SSM 실행, 실제 ALB HTTPS와 버전 확인까지 검증한다. 이번 점검은 이 전체 경로의 성공을 보증하지 않는다.
4. 운영 전환 지시 전까지 배포 잠금과 기존 라우팅을 유지한다. 전환 직전에 공유 서버 여유 자원과 복구 절차를 다시 확인한다.
