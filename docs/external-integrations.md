# 마이티블레싱 ERP 외부 연동 인수인계

운영 주소는 [erp.mightyblessing.com](https://erp.mightyblessing.com)입니다. 이 문서는 AWS 버전 배포 후 사용할 절차입니다. 주소가 열리기 전에는 운영 콜백을 바꾸지 마세요.

**처음에는 로그인 수단 하나만 연결하면 됩니다.** 이메일 또는 Google로 실제 팀원 한 명이 기존 계정에 접속하는지 확인하세요. Slack과 정산 AI 연결은 나중에 각각 추가할 수 있습니다. Slack이 꺼져 있어도 ERP 안에서 결재 알림을 확인하고 증빙을 직접 등록할 수 있습니다.

## 누가 무엇을 하나요?

| 담당 | 할 일 | 완료 기준 |
|---|---|---|
| 팀 연동 담당자 | 사용할 기능과 테스트 계정·채널 선정, Google 또는 Slack 앱 설정 | 필요한 값을 비밀 관리 도구로 서버 담당자에게 전달 |
| ERP 서버 담당자 | ERP 전용 설정 검사, 웹과 워커에 적용, 문제 발생 시 복구 | 적용한 버전과 설정 상태를 확인하고 팀원에게 검수 요청 |
| 업무 담당자 | 기존 계정으로 접속해 예시 건 한 건 확인 | 기존 문서가 보이고 의도한 본인 또는 테스트 채널에만 알림 도착 |

비밀번호, SMTP 주소, 웹후크 URL, 봇 토큰, 인증 코드는 슬랙 대화·이슈·PR·AI 채팅에 붙여 넣지 마세요. 설정 접근 권한이 없으면 아래 변수 이름과 비밀 관리 도구에서 공유한 항목명만 전달하세요. AWS 전체 관리자 권한을 팀원에게 줄 필요는 없습니다.

## 1. 로그인 선택

변경 중에는 기존에 되는 방법을 유지하세요. 새 시크릿 창에서 다른 방법으로 로그인해 기존 문서와 역할을 확인한 뒤 필요 없는 방법을 끕니다. 회사 계정은 `@mightyblessing.com`, 외부인은 ERP 허용 목록의 주소를 사용합니다.

### 이메일로 시작할 때

1. 메일 관리자에게 ERP 발신용 SMTP 접속 정보와 발신 승인을 받은 주소를 요청합니다. [SMTP 연결 형식](https://nodemailer.com/smtp)을 참고하세요.
2. 서버 담당자에게 `SMTP_URL`과 `MAIL_FROM`을 함께 전달합니다. 전자는 `smtps://USER:PASSWORD@HOST:465` 같은 형태입니다. 아이디·비밀번호의 특수 문자는 URL에 맞게 인코딩합니다. 포트와 암호화 방식은 메일 사업자 설정을 따릅니다.
3. [로그인 화면](https://erp.mightyblessing.com/login)에서 **로그인 링크 받기**를 누릅니다. 링크 또는 6자리 코드 한 가지로 들어갑니다. 유효 시간은 10분이며 같은 메일의 재발송 간격은 1분입니다.
4. 메일이 오지 않으면 허용 주소, 스팸함, 발신자 승인과 SMTP 연결을 확인합니다. 로그인 링크가 이전 사이트로 가면 서버의 `APP_ORIGIN`을 확인합니다.

### Google로 시작하거나 추가할 때

1. 조직이 관리하는 Google Cloud 프로젝트에서 [웹 애플리케이션용 OAuth 클라이언트](https://developers.google.com/identity/protocols/oauth2/web-server)를 준비합니다. 사용하는 범위는 `openid email profile`입니다.
2. 승인된 리디렉션 URI에 아래 한 줄을 정확히 등록합니다. 이전 사이트에서 사용하는 주소는 전환이 끝날 때까지 유지합니다.

   ```text
   https://erp.mightyblessing.com/api/auth/google/callback
   ```

3. `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`을 서버 담당자에게 함께 전달합니다.
4. **구글로 로그인**을 눌러 회사 메일과 일치하는 계정을 선택합니다. 기존 문서와 역할이 보이고 사용자 목록에 중복 계정이 없는지 확인합니다. 주소 불일치 오류가 나면 https, 도메인, 경로와 끝의 슬래시를 확인합니다.

## 2. Slack은 필요한 기능만 선택

[ERP 설정 → 슬랙](https://erp.mightyblessing.com/conf/slack)에서 채널 알림, 지출 등록, 일일 요약, 결재 독촉의 설정 상태를 봅니다. **켜짐은 서버에 값이 있다는 뜻입니다.** 실제 수신까지 확인해야 연결이 끝납니다.

| 필요한 기능 | 서버 설정 | 실제 동작 |
|---|---|---|
| 일반 채널 알림 | `SLACK_WEBHOOK_URL` | 결재·변경 등 ERP 알림. 봇이 있으면 지정 수신자에게 DM을 먼저 시도 |
| 전자결재·금액 채널 분리 | 기본 웹후크에 `SLACK_WEBHOOK_DOC`, `SLACK_WEBHOOK_MONEY` 중 필요한 항목 추가 | 전용 주소가 없으면 기본 채널로 전송 |
| 지출 등록과 영수증 첨부 | `SLACK_BOT_TOKEN`과 `SLACK_SIGNING_SECRET` | 명령과 메시지 이벤트를 받아 지출결의서 초안 생성 |
| 일일 요약 | 기본 웹후크와 `SLACK_SCHEDULE_ENABLED=true` | 매일 한국 시간 오전 9시대에 금액 채널 또는 기본 채널로 요약 |
| 결재 독촉 | 봇 토큰과 `SLACK_SCHEDULE_ENABLED=true` | 평일 한국 시간 09~19시 매시 대기자에게 DM 시도 |

**주의** 기본 웹후크와 봇을 모두 등록하고 예약을 켜면 두 예약이 함께 시작됩니다. 예약은 기본 꺼짐입니다. DM이 실패하면 기본 또는 전용 웹후크로 내용이 전달될 수 있습니다. 금액과 결재 내용을 볼 수 있는 사람만 있는 비공개 채널을 지정하세요.

### 알림만 연결하는 순서

1. 조직의 Slack 앱에서 [Incoming Webhooks](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/)를 켭니다. 권한이 제한된 테스트 채널을 선택해 웹후크를 발급합니다.
2. 서버 담당자가 기본 웹후크를 적용한 후 ERP 관리자가 **설정 → 슬랙**에서 알림 항목을 고르고 저장합니다. ERP 주소는 비워 두거나 `https://erp.mightyblessing.com`을 입력합니다.
3. **시험 삼아 한 번 보내기**를 한 번 누릅니다. 테스트 채널에 한 건만 도착하고 ERP 링크가 열리는지 봅니다. 전용 채널과 개인 DM은 각각 별도의 예시 업무로 테스트합니다.

### 영수증과 지출 등록을 추가하는 순서

1. Slack 앱의 봇 토큰과 Signing Secret을 전달합니다. 서버에 적용한 후 [Events API](https://docs.slack.dev/apis/events-api/)와 [슬래시 명령](https://docs.slack.dev/interactivity/implementing-slash-commands/)의 Request URL에 아래 주소를 사용합니다.

   ```text
   https://erp.mightyblessing.com/api/slack/events
   ```

2. 기능별로 필요한 봇 권한을 확인합니다. 명령은 `commands`, 메시지 발송은 `chat:write`, 파일 읽기는 `files:read`, 사용자와 [메일 조회](https://docs.slack.dev/reference/methods/users.lookupByEmail/)는 `users:read`, `users:read.email`을 사용합니다. 공개 채널은 `channels:read`, `channels:history`와 `message.channels`, 비공개 채널은 `groups:read`, `groups:history`와 `message.groups`를 확인합니다. 필요한 채널 종류만 구독하고 권한 변경 후 워크스페이스에 적용합니다.
3. 봇을 테스트 채널에 초대하고 ERP의 **지출 올리는 채널** 또는 해당 행사에 연결한 채널을 저장합니다. 같은 이벤트를 이전 Supabase 함수와 AWS에 동시에 보내지 마세요.
4. 등록한 명령이 `/erp`이면 `/erp 지출 테스트상점 1000 연동확인`을 사용합니다. 사진을 시험할 때는 일반 메시지에 예시 이미지와 `지출 테스트상점 1000 연동확인`을 함께 올립니다. 두 방법은 각각 별개 초안을 만듭니다.
5. ERP에서 해당 초안 한 건의 작성자, 행사, 금액, 첨부를 확인합니다. 실제 상신·승인·지급은 하지 않습니다. 검수 후 테스트 초안은 작성자가 정리합니다.

### 예약 발송은 마지막에 켭니다

이전 예약이 중단됐는지, 수신 대상과 발송 채널이 맞는지 확인합니다. 서버 담당자가 미처리 작업을 확인한 뒤 예약을 켭니다. 해당 시간대에 바로 실행될 수 있습니다. 같은 시간대 요약이나 독촉이 중복되지 않는지 확인합니다. 예약을 끄면 신규 예약과 해당 작업 처리가 멈춥니다. 남은 작업은 보존되므로 재개 전에 이전 작업을 확인합니다. 영수증 처리는 별도입니다.

## 3. 정산 AI 연결이 필요한 팀원만 MCP 설정

1. 기존 ERP 회원 이메일마다 다른 임의 토큰을 발급합니다. 예를 들어 서버 담당자가 `openssl rand -hex 32`로 생성하여 비밀 관리 도구에 보관합니다. 각자 자기 토큰만 받습니다.
2. 서버의 `MCP_TOKENS`에는 `TOKEN_A=user-a@example.test,TOKEN_B=user-b@example.test` 형태로 등록합니다. 예시 값은 사용하지 않습니다.
3. HTTP POST와 Bearer 헤더를 지원하는 클라이언트에 `https://erp.mightyblessing.com/api/mcp`와 `Authorization: Bearer 개인토큰`을 설정합니다. URL에 토큰을 넣지 마세요.
4. `tools/list`로 `list_events`, `get_settlement`, `list_payees`, `draft_settlement` 네 도구를 확인합니다. 예시 행사의 초안 검증에는 반드시 `dryRun: true`를 지정합니다. 생략하면 실제 초안이 저장될 수 있습니다. 승인·지급은 ERP에서만 합니다.
5. 퇴사 또는 분실 시 해당 토큰 매핑을 제거하고 재적용합니다. 이전 토큰으로 접근할 수 없는지 확인합니다.

## 4. 서버 담당자 적용 및 복구

1. 이 브랜치의 `deploy/check-settings.py`와 배포 스크립트가 ERP 호스트에 반영됐는지 확인합니다. 기존 `/etc/mb-erp/runtime.env`를 접근이 제한된 위치에 백업합니다. ERP 전용 설정만 수정하고 `migrate.env`에는 외부 연동 정보를 넣지 않습니다.
2. `runtime.env`는 root 소유, 권한 0600, 한 줄에 한 개의 `KEY=value`를 사용합니다. 사용하지 않는 항목은 제거합니다. `APP_ORIGIN`과 `APP_BASE_URL`은 모두 `https://erp.mightyblessing.com`입니다. DB·S3·세션 비밀값은 유지합니다.
3. 아래 검사를 실행합니다. 파일 형식과 필수값 조합을 확인하며 실제 계정의 권한과 연결은 별도 검수가 필요합니다.

   ```bash
   sudo python3 /etc/mb-erp/check-settings.py /etc/mb-erp
   ```

4. 검사가 성공하면 [ERP 배포 절차](../DEPLOY.md)에 따라 검증된 이미지로 ERP 웹과 워커를 함께 재생성합니다. 이미 운영 중인 환경에서 설정만 바꾸는 경우 GitHub **ERP release** 수동 실행에 승인된 현재 main SHA와 이미지 digest를 사용합니다. 단순 재시작으로는 환경 파일 변경이 반영되지 않습니다. 최초 개방 전에는 잠금을 유지하고 격리 환경에서 검사합니다.
5. [상태 확인](https://erp.mightyblessing.com/api/health)에서 배포 버전과 점검 상태를 확인합니다. [로그인 방식](https://erp.mightyblessing.com/api/auth/methods)과 로그인 후 [연동 상태](https://erp.mightyblessing.com/api/integrations)를 확인하고 새 창에서 실제로 시험합니다. 연결되지 않은 기능의 요청은 404로 거부됩니다.
6. 문제가 생기면 이전 환경 파일을 복원하고 다시 검사한 후 웹과 워커에 재적용합니다. 이미지 복구만으로 환경 파일은 복원되지 않습니다. 노출된 키는 폐기하고 새 키로 교체합니다. GrapeTree 서버 전체를 재시작하지 마세요.

## 완료 보고 양식

- 담당자 및 검수 일시
- 적용한 기능과 아직 꺼 둔 기능
- 확인한 계정·채널의 별칭과 검수 결과
- 기존 자료 확인 여부, 중복 발송 여부
- 남은 문제와 복구 여부

비밀값과 업무 증빙은 보고에서 제외하세요.
