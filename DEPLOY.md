# 배포

`main` 에 올리면 버셀이 알아서 짓고 올린다. 대시보드는 안 건드린다.

## 왜 설정을 전부 `vercel.json` 에 적는가

버셀 설정 화면에서 손으로 맞춰 두면 그 손길이 저장소 어디에도 안 적혀
있다. 다음에 누가 새로 배포하거나 프로젝트를 다시 만들 때, 왜 화면이
안 뜨는지 알아낼 방법이 없다. 그래서 설치·빌드·내보낼 폴더를 전부
파일에 적는다. 프로젝트의 루트 폴더는 저장소 루트 그대로 둔다.

> **`vercel.json` 에는 주석을 달 수 없다.** 버셀은 이 파일을 스키마로
> 검사해서 모르는 칸이 하나라도 있으면 **배포 자체를 거절한다**.
> `"$comment"` 를 넣었다가 "Deployment failed" 만 뜨고 아무 설명도 없이
> 한참 헤맸다. 설명은 전부 이 파일에 적는다.

## 무엇이 어디로 가나

| 주소 | 내용 |
|---|---|
| `/` | 새 앱 (`app/`, React + Vite). `app/dist` 를 그대로 내보낸다. |
| `/old/` | 기존 ERP (`erp.html` → `build.sh` → `index.html`). |

`/old/` 를 같이 올리는 이유: 새 앱에서 안 되는 게 나와도 **공문 뽑을
데가 있어야 한다**. 둘은 같은 슈파베이스를 본다 — `docs` 테이블의
`collection / id / data(jsonb)` 계약이 같아서, 한쪽에서 고친 게 다른
쪽에도 그대로 보인다.

`rewrites` 는 주소마다 화면이 따로 있는 새 앱을 위한 것이다. 어떤
주소로 들어와도 `index.html` 을 주고 나머지는 브라우저에서 고른다.
이게 없으면 `/settle/ev_123` 을 새 탭에서 열 때 404 가 난다.
`assets/` 와 `old/` 는 진짜 파일이라 비켜 간다.

## 열쇠

`app/.env.production` 에 들어 있다. 값은 `config.js` 에 이미 있는 것과
같다 — `anonKey` 는 Publishable 키이고, 브라우저에 그대로 실리라고
만들어진 공개 키다. 막는 건 이 키가 아니라 **RLS** 다.

Secret 키(`sb_secret_…` / `service_role`)는 RLS 를 전부 무시한다.
저장소에도, 버셀 설정에도, 어디에도 넣지 않는다.

## 배포가 안 됐을 때

버셀 대시보드를 못 볼 때도 깃허브에서 결과는 볼 수 있다:

```bash
gh api repos/MightyBlessing/erp-mightyblessing/commits/main/status --jq '.statuses[] | {state, description, target_url}'
```

`target_url` 이 **project-configuration 문서**를 가리키면 `vercel.json`
이 스키마에 안 맞는다는 뜻이다 (모르는 칸이 들어갔거나 오타).
빌드 자체가 깨진 거라면 대시보드의 빌드 기록을 봐야 한다.

빌드가 되는지는 깨끗한 복사본에서 그대로 돌려 보면 된다:

```bash
rm -rf /tmp/cibuild && mkdir /tmp/cibuild && git archive HEAD | tar -x -C /tmp/cibuild && cd /tmp/cibuild && npm --prefix app ci && npm --prefix app run build
```
