# ERP MCP — 클로드·코덱스에서 정산표에 금액 넣기

## 왜

2026-12-08 밤, 은구 기여도 정산을 지피티와 하다가 나온 말이다.

> 최현영 — `erp에 넣기만하면끝~~`
> 최현영 — `@성현빈 mcp만들어주세요`

판단은 이미 사람이 끝냈다. 남은 건 지피티가 뽑아 준 사람별 금액을
ERP 정산표 칸에 손으로 옮겨 적는 일이다. 여덟 명이면 여덟 번 옮겨 적고,
한 칸 틀려도 아무도 모른다. **그 한 단계만** 없앤다.

## 할 수 있는 것 / 없는 것

| | |
|---|---|
| **할 수 있다** | 행사 목록 보기, 정산표 읽기, **작성중**인 정산표의 사례비·참가일수·비고 적기 |
| **할 수 없다** | 상신, 회계 승인, 팀원 확인, 대표 결재, 지급 완료, 장부 기록, 사람 추가·삭제, 재원·비율·상한·일급 고치기 |

승인·지급 도구는 **아예 만들지 않았다.** 권한으로 막은 게 아니라 코드에 없다.
토큰이 새도 결재 줄은 그대로 남는다.

작성중이 아닌 정산표는 거절한다. 결재가 한 칸이라도 진행된 표를 밖에서
고치면, 이미 승인한 사람은 자기가 본 것과 다른 숫자에 도장을 찍은 게 된다.
고쳐야 하면 ERP 에서 돌려보낸 뒤에 한다.

계산도 안 한다. 금액을 칸에 넣기만 하고, **예산 초과 시 전원 동일 비율
축소 · 대표 사례비 = 최고액 · 참가일수 × 일급 · 원천세 회사 부담**은 ERP 가
그대로 다시 센다. 지피티가 계산을 틀려도 ERP 규칙이 이긴다.

> 넘긴 금액이 그대로 나가지 않는다. 예산을 넘기면 전원이 같은 비율로
> 줄어든 금액이 실제 지급액이고, **상신은 막히지 않는다.**
> 도구가 쓰고 나서 줄어든 뒤의 합계를 같이 돌려주니 그걸 보고 판단한다.

## 도구 넷

| 도구 | 하는 일 |
|---|---|
| `list_events` | 행사 목록. `writable` 이 true 인 것만 금액을 넣을 수 있다 |
| `get_settlement` | 정산표 전부 — 재원, 사람별 금액, 예산, 축소 비율, 원천세 |
| `list_payees` | 정산표에 올라 있는 이름과 자리 번호 |
| `draft_settlement` | 사례비 금액 적기. `dryRun: true` 면 저장 없이 미리보기 |

## 올리기

### 1. 토큰 두 개 만들기

한 사람에 하나씩. **출력된 값을 적어 두셔야 한다. 다시 못 본다.**

```bash
openssl rand -hex 32
```

```bash
openssl rand -hex 32
```

### 2. 환경변수

`토큰=메일주소` 를 쉼표로 잇는다. 메일로 `members` 테이블에서 uid 를 찾으므로,
**ERP 명부에 있는 메일이어야** 한다. 사람이 나가면 명부 한 줄 지우는 것으로
토큰이 끊긴다.

```bash
cd ~/dev/erp-mightyblessing && supabase secrets set MCP_TOKENS="첫번째토큰=hyeonbin@mightyblessing.com,두번째토큰=hyunyoung@mightyblessing.com"
```

`SUPABASE_URL` 과 `SUPABASE_SERVICE_ROLE_KEY` 는 넣지 않는다. 자동으로 꽂힌다.

### 3. 함수 올리기

```bash
cd ~/dev/erp-mightyblessing && supabase functions deploy erp-mcp
```

CLI 가 없으면 대시보드 → Edge Functions → Create function → `erp-mcp` →
`supabase/functions/erp-mcp/index.ts` 내용을 붙여넣고 Deploy.
**`verify_jwt` 를 끄는 것을 잊지 않는다** — 들어오는 Authorization 헤더가
Supabase 로그인 토큰이 아니라 우리 MCP 토큰이라, 켜 두면 함수에 닿기도 전에
401 이 난다. (`config.toml` 에 적어 뒀지만 대시보드로 올릴 때는 화면에서 꺼야 한다.)

### 4. 되는지 보기

```bash
curl -s -X POST "https://ykyuhuhhxnlhbfjiuihv.supabase.co/functions/v1/erp-mcp" -H "authorization: Bearer 내토큰" -H "content-type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

도구 넷이 나오면 됐다. `허가되지 않은 요청입니다` 면 토큰이나 명부의 메일이 다르다.

### 5. 클로드·코덱스에 붙이기

```bash
claude mcp add --transport http erp https://ykyuhuhhxnlhbfjiuihv.supabase.co/functions/v1/erp-mcp --header "Authorization: Bearer 내토큰"
```

코덱스나 클로드 데스크탑은 설정 파일에 같은 주소와 헤더를 넣는다.

## 쓰는 법

```
은구 콘서트 정산 지금 어떻게 돼 있어?
→ list_events, get_settlement

최현영 180만, 김준철 120만, 최연훈 90만, 고나연 60만으로 넣어줘.
일단 저장은 하지 말고 예산 안에 들어가는지만 봐줘.
→ draft_settlement(dryRun: true)

좋아 그대로 저장해
→ draft_settlement
```

저장한 뒤 **ERP 정산 화면에서 상신을 직접 누른다.** 거기서부터는 그대로다 —
회계 승인 → 팀원 확인(과반) → 대표 최종결재 → 지급.

## 누가 썼는지

MCP 로 들어온 정산표에는 `mcpBy` · `mcpByName` · `mcpAt` 이 남는다.
나중에 숫자가 이상할 때 「ERP 에서 적은 것」과 「밖에서 들어온 것」을 가를 수 있다.

## 시험

```bash
node --experimental-strip-types supabase/functions/erp-mcp/smoke.ts
```

Supabase 를 가짜로 세우고 도구를 직접 부른다. 막아야 하는 것(결재중·지급완료
정산 거절, 없는 이름, 중복, 설정 안 건드리기)이 앞쪽에 있다. 도구를 고치면
여기부터 고친다.

## 막히면

| 증상 | 원인 |
|---|---|
| `{"code":401,"message":"Missing authorization header"}` | `verify_jwt` 가 아직 켜져 있다 |
| `허가되지 않은 요청입니다` | 토큰이 다르거나, 그 메일이 ERP 명부에 없다 |
| `MCP_TOKENS 가 설정되어 있지 않습니다` | 2번을 안 했다 |
| `「결재중」 상태라 밖에서 고칠 수 없습니다` | 막는 게 맞다. ERP 에서 돌려보낸 뒤 다시 |
