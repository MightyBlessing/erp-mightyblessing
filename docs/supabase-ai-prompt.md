# 팀원이 AI에 붙여넣을 지시문

GitHub와 Supabase에 본인 계정으로 로그인한 뒤 아래 블록을 통째로 복사하세요. 비밀번호나 키를 추가하지 마세요.

```text
마이티블레싱 ERP 이전 준비를 도와줘. 나는 Supabase 담당자야. 이번 범위는 예시 데이터 검증, 운영 원본의 읽기 전용 집계, 승인된 별도 사본을 이용한 로컬 격리 복원 시험, 한국어 결과 보고까지야. 운영 전환은 승인되지 않았어.

1. 저장소 준비
https://github.com/MightyBlessing/erp-mightyblessing.git 의 infra/grapetree-ec2-rds-cicd 브랜치를 사용해. 작업 폴더가 없으면 새 폴더에 이 브랜치만 clone해. 기존 폴더라면 origin, 브랜치, git status를 확인하고 로컬 변경을 보존해. 변경이나 다른 브랜치가 있으면 기존 폴더를 건드리지 말고 새 폴더에 clone해. 깨끗한 같은 브랜치는 fast-forward만 허용하고 원격과 커밋이 일치하는지 확인해. AGENTS.md, docs/supabase-handoff.md, DEPLOY.md의 7·8단계, deploy/source-inventory.sql, scripts/rehearse-restore를 먼저 읽어. 문서에 있는 운영 배포 절차는 실행하지 마.

2. 예시 데이터로 준비 확인
실제 서비스 자격과 환경변수가 없는 로컬 셸에서 Node 24와 로컬 Docker를 확인해. Apple Silicon은 ERP_VERIFY_PLATFORM=linux/arm64 ./scripts/verify 를, 일반 x86_64는 ./scripts/verify 를 실행해. 이어 ./scripts/rehearse-restore --sample 을 실행해. 실패하면 실패 단계와 원인을 정리하고 실제 자료 복원은 보류해. 독립적으로 가능한 집계는 계속해.

3. 운영 원본은 집계만
Supabase 프로젝트 ID ykyuhuhhxnlhbfjiuihv가 맞는지 확인한 후 deploy/source-inventory.sql의 읽기 전용 트랜잭션 전체만 실행해. 결과는 수량과 누락 건수만 사용해. 프로젝트를 확인할 수 없거나 도구가 트랜잭션을 지원하지 않으면 내가 해당 프로젝트 SQL Editor에서 직접 실행할 수 있게 파일 위치와 방법을 알려줘. 결과가 없거나 일부만 보이면 0으로 처리하지 마. 권한 부족, 시간 초과, 누락, 중복이 있으면 원본 수정이나 권한 확대 없이 보고해.

4. 별도 사본이 있는 경우
내가 사용을 승인한 동일 시점 DB·증빙 사본이 있고 예시 검증과 용량 확인을 통과한 경우에만 가이드에 따라 로컬에서 진행해. 실제 운영 프로젝트에서 전체 export를 실행하지 마. 이미 ERP 스냅샷이면 다시 추출하지 마. 복제본 추출이 필요하면 복제 프로젝트 ID와 Storage 주소를 확인하고 운영 원본과 다를 때만 진행해. 비밀값은 내가 직접 로컬에 설정하게 하고 값이나 원문 로그를 요청하거나 출력하지 마. 사본은 암호화된 저장소 외부 경로에 둬. ./scripts/rehearse-restore 에 사본 절대 경로를 전달해. 독립 환경 두 곳에서 재적재, 행·파일·소유자 대조, 장부 합계가 일치하는지 확인해. 사본이 없으면 집계 결과와 추가로 필요한 자료만 보고해.

5. 금지 사항과 종료
운영 데이터 쓰기, 서비스 중단, 예약 작업 정지, AWS·Vercel·DNS·콜백·배포 잠금 변경, 실제 알림 발송, 외부 업로드, 원격 DB나 버킷에 apply 실행, 코드 수정·push·PR·병합·배포는 하지 마. 개인정보·문서 내용·증빙·연결 문자열·키를 채팅, Git, 외부 AI에 노출하지 마. 사본은 임의로 삭제하거나 전송하지 마.
docs/supabase-handoff.md의 보고 양식에 맞춰 예시 검증과 실제 사본 검증을 구분해 작성해. 완료·미확인·중단 항목, 필요한 최소 권한과 다음 담당자를 적고 나에게만 보여준 뒤 종료해.
```
