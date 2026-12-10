#!/bin/bash
# erp-mcp 토큰 만들기.
#
#   bash supabase/functions/erp-mcp/setup.sh
#
# 토큰 두 개를 만들어서, 대시보드에 붙여 넣을 줄과 각자 쓸 명령을
# 집 폴더의 파일 하나에 적어 둔다. 토큰은 화면과 그 파일에만 남는다 —
# 저장소에는 안 들어가고, 클로드한테도 안 간다.
set -euo pipefail

REF="ykyuhuhhxnlhbfjiuihv"
URL="https://${REF}.supabase.co/functions/v1/erp-mcp"
OUT="$HOME/mb-erp-mcp-토큰.txt"

if [ -e "$OUT" ]; then
  echo "이미 있습니다: $OUT"
  echo "다시 만들면 전에 발급한 토큰은 못 쓰게 됩니다."
  read -r -p "그래도 새로 만들까요? (y/N) " yn
  [ "$yn" = "y" ] || { echo "그만둡니다."; exit 0; }
fi

HB="$(openssl rand -hex 32)"
HY="$(openssl rand -hex 32)"

umask 077
cat > "$OUT" <<TXT
마이티블레싱 ERP — MCP 토큰
만든 날: $(date '+%Y-%m-%d %H:%M')

이 파일은 저장소 밖에 있습니다. 슬랙 공개 채널에 올리지 마세요.

────────────────────────────────────────
1) 수파베이스 대시보드 Secrets 에 넣을 줄
────────────────────────────────────────
이름:  MCP_TOKENS
값:    ${HB}=hyeonbin@mightyblessing.com,${HY}=hyunyoung@mightyblessing.com

────────────────────────────────────────
2) 현빈님 클로드에 붙이기
────────────────────────────────────────
claude mcp add --transport http erp ${URL} --header "Authorization: Bearer ${HB}"

클로드 코드 CLI 가 없으면 ~/.claude.json 의 mcpServers 에 이렇게 넣습니다.

  "erp": {
    "type": "http",
    "url": "${URL}",
    "headers": { "Authorization": "Bearer ${HB}" }
  }

────────────────────────────────────────
3) 현영님께 DM 으로 보낼 것 (공개 채널 말고 DM)
────────────────────────────────────────
ERP MCP 붙이는 법입니다. 이 토큰은 현영님 것이라 남 주지 마세요.

claude mcp add --transport http erp ${URL} --header "Authorization: Bearer ${HY}"

────────────────────────────────────────
4) 올린 뒤 되는지 보기
────────────────────────────────────────
curl -s -X POST "${URL}" -H "authorization: Bearer ${HB}" -H "content-type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

도구 넷(list_events · get_settlement · list_payees · draft_settlement)이
나오면 끝입니다.

  허가되지 않은 요청입니다        → MCP_TOKENS 가 안 들어갔거나 값이 다름
  Missing authorization header   → 대시보드에서 verify JWT 를 안 껐음
TXT

echo
echo "토큰 두 개를 만들어 적어 뒀습니다."
echo
echo "  $OUT"
echo
echo "이 파일을 열어서 1번부터 차례로 하시면 됩니다."
echo "다 끝나고 각자 붙이고 나면 지우셔도 됩니다."
echo
