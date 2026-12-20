// 마이티블레싱 ERP — 슬랙 알림 중계 + 예약 알림
//
// 왜 서버를 두는가
//   지금은 브라우저가 슬랙 웹후크로 직접 쏜다. 그래서 세 가지가 안 된다.
//     1. 아무도 ERP를 안 켜면 아무것도 안 나간다 — 「내일이 지급 예정일입니다」를
//        보낼 방법이 없다
//     2. 웹후크 주소가 로그인한 모든 사람에게 보인다. 그 주소를 아는 사람은
//        그 채널에 아무 글이나 쓸 수 있다
//     3. no-cors 라 보냈는지 확인이 안 된다. 주소를 틀려도 모른다
//   이 함수가 셋 다 푼다. 주소는 여기 환경변수에만 있고, 결과를 돌려주고,
//   크론이 매일 깨운다.
//
// 환경변수 (supabase secrets set)
//   SLACK_WEBHOOK_URL        기본 채널 (행사 정산 알림이 여기로 간다)
//   SLACK_WEBHOOK_MONEY      돈 알림 채널 (없으면 위와 같은 곳)
//   SLACK_WEBHOOK_DOC        전자결재 알림 채널 (없으면 위와 같은 곳)
//   APP_BASE_URL             알림 링크에 쓸 ERP 주소
//   CRON_SECRET              예약 알림을 부를 때 쓰는 암호
//   SLACK_SIGNING_SECRET     /지출 이 슬랙에서 온 게 맞는지 보는 열쇠
//   SLACK_BOT_TOKEN          채널 목록·영수증·사람 조회 (xoxb-…)
//
// 슬랙 앱 봇 스코프
//   channels:read groups:read            채널 목록
//   channels:history groups:history      영수증 글을 보기 위해
//   files:read                           영수증 내려받기
//   users:read users:read.email          올린 사람 ↔ ERP 계정 맞추기
//   chat:write                           스레드 답장
// 스코프를 바꾸면 반드시 Reinstall. 봇을 그 채널에 초대해야 글이 보인다.
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY   (대시보드가 자동으로 넣어준다)

const J = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { "content-type": "application/json", ...CORS },
  });

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, apikey",
  "access-control-allow-methods": "POST, OPTIONS",
};

const env = (k: string) => Deno.env.get(k) ?? "";
const won = (n: number) => Math.round(n || 0).toLocaleString("ko-KR") + "원";

/* 한국 시간 기준 오늘. UTC 로 끊으면 새벽에 하루가 밀린다. */
function todayKST(): string {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
function addDays(ymd: string, n: number): string {
  const d = new Date(ymd + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* 어느 채널로 보낼지. 「행사 알림이랑 회계·전자결재 알림이 따로
   왔으면 좋겠어」 — 2026-12-13 회의. 돈이 먼저다: 지급·정산 완료는
   어디서 나왔든 돈 이야기이고, 돈만 따로 보겠다고 적어 둔 뜻을
   결재 채널이 가로채면 안 된다.
   없는 채널은 조용히 기본 채널로 떨어진다 — 알림이 끊기는 것보다 낫다. */
function hookVar(ch: string): string {
  if (ch === "money") return "SLACK_WEBHOOK_MONEY";
  if (ch === "doc") return "SLACK_WEBHOOK_DOC";
  return "SLACK_WEBHOOK_URL";
}

async function postSlack(text: string, ch: string | boolean = "") {
  /* 옛 호출부는 money 를 true/false 로 넘긴다. */
  const want = ch === true ? "money" : ch === false ? "" : String(ch || "");
  const name = hookVar(want);
  const url = env(name) || env("SLACK_WEBHOOK_URL");
  const money = name;
  if (!url) return { ok: false, error: "웹후크 주소가 설정되어 있지 않습니다" };
  /* 칸을 헷갈려 봇 토큰을 여기 넣는 일이 생긴다. 그대로 fetch 하면
     「Invalid URL」 한 줄만 돌아오고, 그 말로는 어느 칸이 잘못됐는지
     알 수 없다. 무엇이 들어왔는지 말해 준다 — 단, 값은 안 보여준다. */
  if (!/^https:\/\/hooks\.slack\.com\//.test(url)) {
    return {
      ok: false,
      error: url.startsWith("xoxb-")
        ? `${money} 에 봇 토큰이 들어가 있습니다. ` +
          "웹후크 주소(https://hooks.slack.com/services/…)로 바꾸고, 토큰은 SLACK_BOT_TOKEN 에 넣어주세요."
        : `${money} 이 웹후크 주소가 아닙니다. ` +
          "https://hooks.slack.com/services/… 로 시작해야 합니다.",
    };
  }
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  const body = await r.text();
  /* 슬랙은 성공하면 ok 한 줄만 준다. 실패는 invalid_token 같은 글자가 온다. */
  return r.ok && body.trim() === "ok"
    ? { ok: true }
    : { ok: false, error: `슬랙이 거부했습니다 (${r.status} ${body.slice(0, 120)})` };
}

/* 서비스 키로 읽는다. 읽기만 한다 — 이 함수는 아무것도 고치지 않는다. */
async function docs(collection: string) {
  const r = await fetch(
    `${env("SUPABASE_URL")}/rest/v1/docs?collection=eq.${collection}&select=id,data`,
    {
      headers: {
        apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
        authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
    },
  );
  if (!r.ok) throw new Error(`${collection} 읽기 실패 ${r.status}`);
  return (await r.json()) as { id: string; data: Record<string, unknown> }[];
}

const base = () => (env("APP_BASE_URL") || "").replace(/\/+$/, "") + "/";

/* ── 링크는 새 화면 주소로 (2026-12-15) ──
   옛 화면은 우물정자 뒤에 주소를 붙였다. 새 화면 라우터는 그 뒤를
   읽지 않으므로 옛 꼴로 보내면 그 문서가 아니라 첫 화면이 열린다.
   팀원 확인 입구가 슬랙 DM 이라, 링크가 어긋나면 확인이 멈춘다.

   APP_BASE_URL 은 사이트 뿌리여야 한다. 옛 화면 폴더를 가리키고
   있으면 여기를 고쳐도 소용없다 — 옛 화면은 이제 안 띄운다. */
const docUrl = (id: string) => `${base()}docs/d/${id}`;
const evUrl = (id: string) => `${base()}settle/${id}`;
const foot = () => {
  const b = base();
  const h = b.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return `:large_purple_circle: *마이티블레싱 ERP* · <${b}|${h}>`;
};

/* ───────── 사람 찾기 ─────────
   uid 로 이름과 메일 주소를 안다. 메일이 있어야 슬랙에서 사람을 찾는다. */
async function memberMap() {
  const r = await fetch(
    `${env("SUPABASE_URL")}/rest/v1/members?select=uid,name,email`,
    {
      headers: {
        apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
        authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
    },
  );
  if (!r.ok) return {} as Record<string, { name: string; email: string }>;
  const rows = (await r.json()) as { uid: string; name: string; email: string }[];
  const out: Record<string, { name: string; email: string }> = {};
  rows.forEach((x) => {
    out[x.uid] = { name: x.name || "", email: x.email || "" };
  });
  return out;
}
function daysBetween(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return 0;
  const a = Date.parse(from + "T00:00:00Z"), b = Date.parse(to + "T00:00:00Z");
  return Math.max(0, Math.round((b - a) / 86400000));
}

/* ───────── 독촉 ─────────
   상신하는 순간 쪽지가 한 통 간다. 그걸 못 보면 그걸로 끝이었다.
   멈춘 결재가 일주일을 가는 이유가 그것이다.

   업무시간에 한 시간에 한 번, 「지금 당신 차례」인 사람에게만 보낸다.
   채널에는 안 뿌린다 — 남의 일이 섞여 흐르면 자기 차례도 같이
   흘려보낸다. 그게 지금까지 일어난 일이다.

   차례가 아닌 사람에게는 아무것도 안 간다. 할 일이 없는 사람에게
   매시간 울리면 그 사람은 다음부터 이 알림을 안 본다. */
async function nag() {
  const t = todayKST();
  const [dd, ev, ap, cf, pe, mem] = await Promise.all([
    docs("docs"),
    docs("events"),
    docs("approvals"),
    docs("config"),
    docs("people"),
    memberMap(),
  ]);

  type ND = Record<string, any>;
  const roles =
    ((cf.find((x) => x.id === "roles")?.data as ND)?.map || {}) as Record<string, string>;
  const accUids = Object.keys(roles).filter((u) => roles[u] === "accounting");
  const ceoUids = Object.keys(roles).filter((u) => roles[u] === "ceo");

  /* 사람마다 자기 앞으로 온 것만 모은다. */
  const jobs: Record<string, string[]> = {};
  const add = (uid: string, line: string) => {
    if (!uid) return;
    (jobs[uid] = jobs[uid] || []).push(line);
  };
  const aging = (d: unknown) => {
    const n = daysBetween(String(d || "").slice(0, 10), t);
    return n > 0 ? ` · ${n}일째` : "";
  };

  /* 문서 — 결재선에서 아직 안 누른 첫 사람이 차례다. */
  dd.forEach((x) => {
    const d = x.data as ND;
    if (!d) return;
    if (d.status !== "submitted" && d.status !== "progress") return;
    const steps = (d.steps || []) as ND[];
    const i = steps.findIndex((s) =>
      s.state !== "approved" && s.state !== "rejected"
    );
    if (i < 0) return;
    add(
      steps[i].uid,
      `• <${docUrl(x.id)}|${d.title || "문서"}>${aging(d.updatedAt || d.createdAt)}`,
    );
  });

  /* 정산 — 화면(evTurn)과 같은 규칙이다.
     회계 전원 → 계정이 연결된 팀원 전원 확인 → 대표 → 그다음은 지급,
     그리고 지급은 다시 회계 차례다. 결재가 끝났다고 알림이 끊기면
     승인된 채로 돈이 안 나간 건을 아무도 안 본다. */
  const pidUid: Record<string, string> = {};
  pe.forEach((x) => {
    const pr = x.data as ND;
    if (pr && pr.uid) pidUid[x.id] = String(pr.uid);
  });
  const okAcc: Record<string, string[]> = {};
  const okConf: Record<string, string[]> = {};
  const okCeo: Record<string, boolean> = {};
  const since = submitAtMap(ap);
  ap.forEach((x) => {
    const a = x.data as ND;
    if (!a || !a.eventId) return;
    if (!sameRound(a, since)) return;
    if (a.kind === "accounting") {
      (okAcc[a.eventId] = okAcc[a.eventId] || []).push(a.uid);
    }
    if (a.kind === "confirm") {
      (okConf[a.eventId] = okConf[a.eventId] || []).push(a.uid);
    }
    if (a.kind === "ceo") okCeo[a.eventId] = true;
  });
  ev.forEach((x) => {
    const e = x.data as ND;
    if (!e) return;
    if (e.status !== "submitted" && e.status !== "approved") return;
    if (!accUids.length) return; /* 회계가 없으면 아무도 못 넘긴다 */
    const name = `${e.name || "행사"} 정산`;
    const href = `<${evUrl(x.id)}|${name}>`;

    const accDone = accUids.filter((u) => (okAcc[x.id] || []).indexOf(u) < 0);
    /* 계정이 연결된 팀원만 확인을 누를 수 있다. 명부에만 있는 사람은
       누를 데가 없으니 세지 않는다. */
    const needConf: string[] = [];
    ((e.members || []) as ND[]).forEach((m) => {
      const u = pidUid[String(m && m.pid || "")];
      if (!u || needConf.indexOf(u) >= 0) return;
      /* ── 회계·대표는 팀원 확인에서 뺀다 (2026-12-15, 현빈님 결정) ──
         회계는 2단계에서 전원이 검토하고 대표는 4단계에서 최종결재한다.
         팀원 확인에도 넣으면 같은 사람이 두 번 세어져, 회계 둘이 누른
         것만으로 과반이 차 버린다. 그러면 정작 돈을 받는 팀원은 한 명도
         제 금액을 안 보고 넘어간다. 화면(confirmListOf)은 이미 뺐는데
         여기만 안 빼고 있었다. */
      if (roles[u] === "accounting" || roles[u] === "ceo") return;
      needConf.push(u);
    });
    const leftConf = needConf.filter((u) => (okConf[x.id] || []).indexOf(u) < 0);
    /* ── 과반이면 대표로 넘어간다 ──
       여기만 전원을 기다리고 있었다. 주석에는 화면(evTurn)과 같은
       규칙이라고 적혀 있었는데 실제로는 달랐다. 한 사람이 답을 안 하면
       화면은 대표 차례인데 독촉은 그 사람을 계속 불렀다. */
    const confNeed = needConf.length
      ? Math.floor(needConf.length / 2) + 1
      : 0;
    const confDone = (needConf.length - leftConf.length) >= confNeed;

    const ceoDone = !!okCeo[x.id];
    const settled = e.status === "approved" ||
      (!accDone.length && ceoDone);

    if (e.status === "paid") return;
    if (settled) {
      /* 결재는 끝났고 지급만 남았다 — 회계 차례 */
      accUids.forEach((u) =>
        add(u, `• ${href} · 지급 차례입니다${aging(e.updatedAt)}`)
      );
      return;
    }
    if (accDone.length) {
      accDone.forEach((u) => add(u, `• ${href}${aging(e.updatedAt)}`));
      return;
    }
    if (!confDone) {
      leftConf.forEach((u) =>
        add(u, `• ${href} · 내 금액 확인${aging(e.updatedAt)}`)
      );
      return;
    }
    if (!ceoDone) {
      ceoUids.forEach((u) => add(u, `• ${href}${aging(e.updatedAt)}`));
    }
  });

  const uids = Object.keys(jobs);
  if (!uids.length) return { ok: true, skipped: "결재 차례인 사람이 없습니다" };

  let sent = 0, miss = 0;
  for (const u of uids) {
    const mail = (mem[u] || {}).email || "";
    if (!mail) { miss++; continue; }
    const lines = jobs[u];
    const text = [
      `:bell: 결재가 기다립니다 — ${lines.length}건`,
      `${(mem[u] || {}).name || ""} 님 차례입니다`,
      ...lines,
      `:arrow_upper_right: <${base()}|ERP 열기>`,
      foot(),
    ].join("\n");
    if (await dmByEmail(mail, text)) sent++;
    else miss++;
  }
  return { ok: true, sent, miss, people: uids.length };
}

/* ───────── 예약 알림 ─────────
   매일 아침 한 번. 오늘 줄 돈, 늦은 돈, 묵은 결재를 한 장으로 묶는다.
   보낼 게 없으면 안 보낸다. 빈 알림이 매일 오면 다음부터 안 읽는다. */
async function digest() {
  const t = todayKST();
  const soon = addDays(t, 1);
  const [all, dev, dap, dcf, dmem] = await Promise.all([
    docs("docs"),
    docs("events"),
    docs("approvals"),
    docs("config"),
    memberMap(),
  ]);

  type D = Record<string, any>;
  const exp = all.filter((x) => (x.data as D)?.type === "expense");

  const total = (d: D) =>
    (d.items || []).reduce(
      (a: number, it: D) => a + (+it.qty || 0) * (+it.price || 0),
      0,
    );
  const approved = (d: D) => {
    const st = d.status;
    if (st === "rejected" || st === "canceled" || st === "draft") return false;
    const steps = d.steps || [];
    return steps.length > 0 &&
      steps.every((s: D) => s.state === "approved");
  };
  const paid = (d: D) => (d.pay || {}).state === "paid";
  const sched = (d: D) => String((d.pay || {}).schedOn || "").slice(0, 10);

  const live = exp.map((x) => ({ id: x.id, d: x.data as D }))
    .filter((x) => approved(x.d) && !paid(x.d));

  const dueToday = live.filter((x) => sched(x.d) === t);
  const dueSoon = live.filter((x) => sched(x.d) === soon);
  const late = live.filter((x) => sched(x.d) && sched(x.d) < t);
  const noPlan = live.filter((x) => !sched(x.d));

  /* 결재가 멈춰 있는 것 — 올린 지 사흘이 지났는데 아직 도는 중.
     status 칸만 보면 안 된다. 화면은 결재선을 보고 상태를 계산하고
     (docStatus) 저장된 status 는 'submitted' 인 채로 둔다. 그래서
     진작 결재가 다 끝난 문서도 DB 에는 영원히 'submitted' 이고,
     그것만 세면 끝난 문서를 사흘째부터 평생 독촉한다. 들어가 보면
     할 게 없다던 그 알림이 이것이다. 결재선에 아직 안 누른 사람이
     남아 있는 것만 진짜로 멈춘 것이다. */
  const waiting = (d: D) => {
    const st = d.status;
    if (st === "draft" || st === "canceled" || st === "rejected") return false;
    const steps = (d.steps || []) as D[];
    if (!steps.length) return false;
    if (steps.some((s: D) => s.state === "rejected")) return false;
    return steps.some((s: D) => s.state !== "approved");
  };
  const stuck = all.map((x) => ({ id: x.id, d: x.data as D }))
    .filter((x) => {
      if (!waiting(x.d)) return false;
      const at = String(x.d.updatedAt || x.d.createdAt || "").slice(0, 10);
      return at && at < addDays(t, -3);
    });

  /* 행사 정산 — 결재가 다 끝났는데 지급이 안 된 것. 화면에서는
     「승인됨 · 지급 대기」로 서 있는 건이다. 여태 아침 알림은 지출
     결의서만 봐서, 정산은 승인되는 순간 어디에도 안 나왔다. */
  const dRoles =
    ((dcf.find((x) => x.id === "roles")?.data as D)?.map || {}) as Record<string, string>;
  const dAcc = Object.keys(dRoles).filter((u) => dRoles[u] === "accounting");
  const dOkAcc: Record<string, string[]> = {};
  const dOkCeo: Record<string, boolean> = {};
  const dSince = submitAtMap(dap);
  dap.forEach((x) => {
    const a = x.data as D;
    if (!a || !a.eventId) return;
    if (!sameRound(a, dSince)) return;
    if (a.kind === "accounting") {
      (dOkAcc[a.eventId] = dOkAcc[a.eventId] || []).push(a.uid);
    }
    if (a.kind === "ceo") dOkCeo[a.eventId] = true;
  });
  const payWait = dev.map((x) => ({ id: x.id, d: x.data as D }))
    .filter((x) => {
      const e = x.d;
      if (!e || e.status === "paid" || e.status === "draft") return false;
      if (e.status === "approved") return true;
      if (e.status !== "submitted") return false;
      if (!dAcc.length) return false;
      return dAcc.every((u) => (dOkAcc[x.id] || []).indexOf(u) >= 0) &&
        !!dOkCeo[x.id];
    })
    .map((x) => {
      const n = daysBetween(String(x.d.updatedAt || "").slice(0, 10), t);
      return {
        id: x.id,
        name: `${x.d.name || "행사"} 정산`,
        age: n > 0 ? ` · 승인 후 ${n}일째` : "",
      };
    });

  /* 행사 정산 — 아직 결재가 도는 중인데 하루 넘게 안 움직인 것.
     여태 아침 알림은 「결재가 다 끝났는데 지급이 안 된 것」만 봤다.
     그래서 회계 차례나 팀원 확인 차례나 대표 차례에 서 있는 정산은
     어디에도 안 나왔다. 그 자리에서 보내는 알림을 한 번 놓치면
     아무도 다시 부르지 않는다 — 아침에 한 번은 짚어야 한다.

     문서는 사흘인데 정산은 하루로 둔다. 돈이 나가야 끝나는 일이고,
     사람이 열 명 걸려 있어 하루만 멈춰도 다 같이 기다린다. */
  const evStuck = dev.map((x) => ({ id: x.id, d: x.data as D }))
    .filter((x) => {
      const e = x.d;
      if (!e || e.status !== "submitted") return false;
      if (!dAcc.length) return false;
      const accDone = dAcc.every((u) => (dOkAcc[x.id] || []).indexOf(u) >= 0);
      /* 둘 다 끝났으면 지급 대기라 payWait 가 본다. */
      if (accDone && dOkCeo[x.id]) return false;
      const at = String(e.updatedAt || e.createdAt || "").slice(0, 10);
      return !!at && at < addDays(t, -1);
    })
    .map((x) => {
      const accDone = dAcc.every((u) => (dOkAcc[x.id] || []).indexOf(u) >= 0);
      const n = daysBetween(String(x.d.updatedAt || "").slice(0, 10), t);
      return {
        id: x.id,
        name: `${x.d.name || "행사"} 정산`,
        whose: accDone ? "팀원 확인 · 대표 결재 차례" : "회계 검토 차례",
        age: n > 0 ? ` · ${n}일째` : "",
      };
    });

  if (
    !dueToday.length && !dueSoon.length && !late.length && !stuck.length &&
    !payWait.length && !evStuck.length
  ) {
    return { ok: true, skipped: "알릴 것이 없습니다" };
  }

  const line = (x: { id: string; d: D }) =>
    `• <${docUrl(x.id)}|${x.d.title || "지출결의서"}> ${won(total(x.d))}` +
    (x.d.payee ? ` · ${x.d.payee}` : "");

  const L: string[] = [`:alarm_clock: 오늘 챙길 것`, t];
  if (late.length) {
    L.push(`*예정일이 지났습니다 — ${late.length}건*`);
    late.forEach((x) => L.push(line(x) + ` · 예정 ${sched(x.d)}`));
  }
  if (dueToday.length) {
    L.push(`*오늘 지급 예정 — ${dueToday.length}건*`);
    dueToday.forEach((x) => L.push(line(x)));
  }
  if (dueSoon.length) {
    L.push(`*내일 지급 예정 — ${dueSoon.length}건*`);
    dueSoon.forEach((x) => L.push(line(x)));
  }
  if (noPlan.length) {
    L.push(
      `*예정일을 안 잡은 승인 건 — ${noPlan.length}건 · ${
        won(noPlan.reduce((a, x) => a + total(x.d), 0))
      }*`,
    );
  }
  if (stuck.length) {
    const whose = (d: D) => {
      const steps = (d.steps || []) as D[];
      const s = steps.find((s: D) =>
        s.state !== "approved" && s.state !== "rejected"
      );
      if (!s) return "";
      const n = s.name || (dmem[String(s.uid || "")] || {}).name || "";
      return n ? ` · ${n} 님 차례` : "";
    };
    L.push(`*사흘 넘게 결재가 멈춰 있습니다 — ${stuck.length}건*`);
    stuck.slice(0, 5).forEach((x) =>
      L.push(
        `• <${docUrl(x.id)}|${x.d.title || x.d.subject || "문서"}>` +
          whose(x.d),
      )
    );
  }
  if (payWait.length) {
    L.push(`*결재가 끝났는데 아직 지급 전입니다 — ${payWait.length}건*`);
    payWait.slice(0, 8).forEach((x) =>
      L.push(`• <${evUrl(x.id)}|${x.name}>${x.age}`)
    );
  }
  if (evStuck.length) {
    L.push(`*정산 결재가 멈춰 있습니다 — ${evStuck.length}건*`);
    evStuck.slice(0, 8).forEach((x) =>
      L.push(`• <${evUrl(x.id)}|${x.name}> · ${x.whose}${x.age}`)
    );
  }
  L.push(`:arrow_upper_right: <${base()}acct/pay|지출 현황 보기>`);
  L.push(foot());

  return await postSlack(L.join("\n"), true);
}

/* ───────── 슬랙에서 문서 초안 ─────────
   「/지출 교촌치킨 52000 스태프 야식」 한 줄로 지출결의서 초안이 생긴다.
   끝에 「카드」·「대납」·「현금」을 붙이면 결제수단까지 같이 적힌다.
   영수증을 손에 든 그 자리에서 치라는 것이다. 자리에 돌아와 ERP 를 켤
   즈음엔 이미 금액을 잊는다.

   기안자는 비워 둔다. 슬랙 사용자가 ERP 의 누구인지 알려면 봇 토큰과
   이메일 조회 권한이 더 필요한데, 그 권한을 더 받느니 ERP 에서 「내 것으로」
   한 번 누르는 편이 낫다. 누가 쳤는지는 적어 둔다. */

/* 슬랙이 보낸 게 맞는지 본다. 이 함수는 문지기를 꺼 둬서 주소만 알면
   누구나 두드릴 수 있다. 서명이 유일한 자물쇠다. */
async function slackSigned(raw: string, ts: string, sig: string) {
  const secret = env("SLACK_SIGNING_SECRET");
  if (!secret || !ts || !sig) return false;
  /* 다섯 달 전에 가로챈 요청을 오늘 다시 보내는 걸 막는다. */
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`v0:${ts}:${raw}`),
  );
  const mine = "v0=" +
    [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (mine.length !== sig.length) return false;
  /* 글자를 하나씩 비교하되 틀려도 끝까지 간다. 빨리 포기하면 그 시간차로
     정답을 한 글자씩 알아낼 수 있다. */
  let diff = 0;
  for (let i = 0; i < mine.length; i++) diff |= mine.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

const ephemeral = (text: string) =>
  J({ response_type: "ephemeral", text });

/* 문서번호는 서버가 붙이지 않는다 (2026-12-15, 현빈님 결정).
   슬랙에서 만든 지출결의서도 초안일 뿐이고, 번호는 ERP에서 최종
   결재가 끝나는 순간 붙는다. 여기서 미리 매기면 결재까지 못 간
   초안이 번호를 먹어 대장에 구멍이 남는다. */

/* ── 이번 회차의 도장만 센다 — 앱의 progress() 와 같은 규칙이어야 한다 ──
   돌려보내도 결재 기록은 지우지 않는다. 그래서 세는 쪽까지 지난 회차를
   같이 세면, 다시 올리는 순간 회계 승인이 끝난 것으로 잡혀 독촉 DM 과
   아침 알림이 틀린 사람을 부른다. 마지막 「결재 올리기」 시각을 회차의
   시작으로 본다. 올린 기록이 없는 옛 정산은 가를 선이 없으니 전부 센다. */
function submitAtMap(rows: { data: any }[]): Record<string, string> {
  const m: Record<string, string> = {};
  rows.forEach((x) => {
    const a = x.data as Record<string, any>;
    if (!a || !a.eventId || a.kind !== "submit") return;
    const at = String(a.at || "");
    if (at > (m[String(a.eventId)] || "")) m[String(a.eventId)] = at;
  });
  return m;
}

function sameRound(a: Record<string, any>, since: Record<string, string>) {
  return String(a.at || "") >= (since[String(a.eventId)] || "");
}

/* 행사 채널에서 쓰는 돈이 다 그 행사 것은 아니다. 사무실 커피, 택배비처럼
   회사 운영비가 섞인다. 「운영비」 한 마디를 넣으면 행사에 안 단다.
   거꾸로는 안 둔다 — 운영 채널에서 행사 이름을 받아 적게 하면 오타가 나고,
   오타는 조용히 틀린 행사에 꽂힌다. */
function stripOps(text: string) {
  const w = text.trim().split(/\s+/).filter(Boolean);
  const keep: string[] = [];
  let ops = false;
  for (const x of w) {
    if (/^#?(운영비|운영|공통|회사)$/.test(x)) { ops = true; continue; }
    keep.push(x);
  }
  return { text: keep.join(" "), ops };
}

/* 어떻게 결제했는지를 명령에서 뽑는다 (2026-12-13 회의).
   「마블 카드로 결제한 건지 돈으로 쓴 건지를 적게끔」. 안 적으면
   계좌이체로 둔다 — 지금까지와 같다. 쓰인 낱말은 내역에서 빼지만,
   거래처 자리에 있던 것은 건드리지 않는다. */
const METHOD_WORD: [RegExp, string][] = [
  [/^#?(카드|법인카드|마블카드)$/, "card"],
  [/^#?(대납|개인대납|개인돈|내돈|사비)$/, "adv"],
  [/^#?(현금)$/, "cash"],
  [/^#?(이체|계좌|계좌이체)$/, "bank"],
];
const METHOD_KO: Record<string, string> = {
  bank: "계좌이체",
  card: "마블 법인카드",
  cash: "현금",
  adv: "개인 대납 (돌려받기)",
};
function stripMethod(text: string) {
  const w = text.trim().split(/\s+/).filter(Boolean);
  const keep: string[] = [];
  let method = "";
  for (const x of w) {
    const hit = METHOD_WORD.find(([re]) => re.test(x));
    /* 첫 낱말은 거래처다. 「현금」이라는 가게에 준 돈일 수도 있으니
       거기서는 안 뺀다. */
    if (hit && keep.length) { method = method || hit[1]; continue; }
    keep.push(x);
  }
  return { text: keep.join(" "), method: method || "bank" };
}

/* 「교촌치킨 52000 스태프 야식」 → 거래처 / 금액 / 내역.
   금액은 처음 나오는 숫자 덩어리로 본다. 쉼표는 빼고 읽는다. */
function parseExpense(text: string) {
  const w = text.trim().split(/\s+/).filter(Boolean);
  let i = w.findIndex((x) => /^[0-9][0-9,]*원?$/.test(x));
  if (i < 0) return null;
  const amt = Number(w[i].replace(/[,원]/g, ""));
  if (!amt) return null;
  return {
    payee: w.slice(0, i).join(" "),
    amt,
    what: w.slice(i + 1).join(" "),
  };
}

/* 채널이 곧 사업이다. #campus-worship 에서 친 지출은 캠퍼스워십 것이다.
   매번 행사를 골라 넣으라고 하면 결국 안 고르고, 행사별 수지가 빈다.
   정산 화면의 「슬랙 채널」 칸에 적어 두면 여기서 찾는다. */
async function eventOfChannel(chId: string, chName: string) {
  const norm = (x: string) => String(x || "").trim().replace(/^#/, "").toLowerCase();
  const id = norm(chId), nm = norm(chName);
  if (!id && !nm) return null;
  let rows;
  try {
    rows = await docs("events");
  } catch {
    return null;
  }
  for (const r of rows) {
    const tag = norm(String((r.data as any)?.slackCh || ""));
    if (tag && (tag === id || tag === nm)) {
      return { id: r.id, name: String((r.data as any)?.name || "") };
    }
  }
  return null;
}

async function slashExpense(
  text: string,
  who: string,
  chId = "",
  chName = "",
  whoId = "",
) {
  const linked = await eventOfChannel(chId, chName);
  const cmd = await cmdChannel();
  if (!linked && !sameCh(cmd, chName) && !sameCh(cmd, chId)) {
    return ephemeral(
      "이 채널에서는 지출을 올릴 수 없습니다. 행사에 연결된 채널이나 지출 채널에서 올려주세요." +
        (cmd ? ` (지출 채널: ${cmd.startsWith("#") ? cmd : "#" + cmd})` : ""),
    );
  }
  const cut = stripOps(text);
  const pay = stripMethod(cut.text);
  const got = parseExpense(pay.text);
  if (!got || !got.payee) {
    return ephemeral(
      "이렇게 쳐주세요 — `/지출 교촌치킨 52000 스태프 야식`\n" +
      "카드로 쓰셨으면 `카드`, 본인 돈으로 쓰셨으면 `대납`을 뒤에 붙여주세요.\n" +
        "`거래처 금액 내역` 순서입니다. 내역은 없어도 됩니다.",
    );
  }
  const ev = cut.ops ? null : linked;
  /* ── 기안자는 슬랙에서 올린 사람이다 (2026-12-20) ──
     여태 비워 두고 「ERP 에서 집는 사람이 1차 결재자가 된다」고 적어
     뒀는데, 그 바람에 지출결의서에 기안자 칸이 빈 채로 나갔다. 돈을
     돌려받을 사람이 누군지가 빠진 것이다. 결재선은 그대로 비워 둔다 —
     비는 게 맞는 건 결재선이지 기안자가 아니었다.

     슬랙 사람과 ERP 사람을 잇는 것은 메일 주소뿐이다. 못 찾으면
     예전처럼 비워 두고 넘어간다. 기안자를 못 찾았다고 지출을 아예
     막으면 슬랙에서 올리는 길이 통째로 끊긴다. */
  const mine = await erpUidOf(whoId);
  /* ── 대납은 받는사람이 가게가 아니라 올린 사람이다 (2026-12-20) ──
     명령어의 첫 낱말을 그대로 받는사람에 넣었다. 그래서 본인 돈으로
     내고 돌려받는 건인데 받는사람이 식당 이름으로 적혔고, 계좌는
     빈 칸이라 회계가 슬랙 스레드를 거슬러 올라가 계좌를 손으로
     찾아 이체했다. 돈이 어디로 가는지가 종이에 안 적힌 것이다.

     쓴 곳은 버리지 않는다 — 내역 비고에 남긴다. 어디서 썼는지는
     나중에 장부를 볼 때 필요한 정보다. */
  const adv = pay.method === "adv";
  const spentAt = adv && mine ? got.payee : "";
  const payTo = spentAt ? mine!.name || got.payee : got.payee;
  const wallet = adv && mine
    ? await payInfoOf(mine.uid)
    : { bank: "", acct: "" };
  const rows = await docs("docs");
  const now = new Date().toISOString();
  const id = "d" + Date.now() + Math.floor(Math.random() * 1000);
  const body = {
    type: "expense",
    title: "지출결의서",
    no: "",
    date: todayKST(),
    eventId: ev?.id || "",
    account: "기타",
    method: pay.method,
    payee: payTo,
    payeeBank: wallet.bank,
    payeeAcct: wallet.acct,
    dueDate: "",
    note: mine
      ? `슬랙에서 ${who} 님이 올린 초안입니다. 내용을 확인하고 결재선을 넣어 올려주세요.`
      : `슬랙에서 ${who} 님이 올린 초안입니다. ERP 계정을 못 찾아 기안자가 비어 ` +
        `있습니다 — 슬랙 메일과 ERP 로그인 메일이 같아야 합니다.`,
    items: [{
      name: got.what || got.payee,
      qty: 1,
      price: got.amt,
      note: spentAt ? `${spentAt}에서 씀` : "",
    }],
    pay: { state: "pending", at: "", by: "", memo: "" },
    /* 결재선은 비워 둔다. ERP 에서 집는 사람이 1차 결재자가 된다. */
    steps: [],
    status: "draft",
    drafter: mine?.uid || "",
    fromSlack: { user: who, uid: whoId, at: now },
    createdAt: now,
    updatedAt: now,
  };
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/docs`, {
    method: "POST",
    headers: {
      apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
      authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify({
      collection: "docs",
      id,
      data: body,
      updated_at: now,
    }),
  });
  if (!r.ok) {
    return ephemeral(`초안을 못 만들었습니다 (${r.status}). 잠시 뒤 다시 해보세요.`);
  }
  return ephemeral(
    `:memo: *지출결의서 초안* — ${got.payee} ${won(got.amt)}` +
      (got.what ? `\n${got.what}` : "") +
      `\n*결제* ${METHOD_KO[pay.method] || pay.method}` +
      (spentAt ? `\n*받는사람* ${payTo}` : "") +
      (adv && mine && !wallet.acct
        ? `\n:warning: 계좌가 명부에 없어 비워 뒀습니다. ERP 명부에 넣어 두시면 ` +
          `다음부터 저절로 적힙니다.`
        : "") +
      (adv && !mine
        ? `\n:warning: ERP 계정을 못 찾아 받는사람을 그대로 뒀습니다.`
        : "") +
      (ev
        ? `\n*행사* ${ev.name}`
        : cut.ops
        ? `\n*사업* 운영비`
        : chName
        ? `\n_이 채널에 묶인 행사가 없습니다. 운영비로 들어왔습니다._`
        : "") +
      `\n:arrow_upper_right: <${docUrl(id)}|ERP에서 열어 올리기>` +
      `\n_아직 올라가지 않았습니다. 열어서 확인하고 상신해 주세요._`,
  );
}

/* 명령 이름이 무엇으로 등록됐든 받는다. 슬랙이 한글 이름을 받아주면
   /지출 로, 아니면 /erp 지출 … 로 쓸 수 있게. */
function kindOf(w: string) {
  const x = (w || "").replace(/^\//, "").trim();
  if (/^(지출|expense|exp)$/i.test(x)) return "expense";
  return "";
}

async function slash(raw: string) {
  const f = new URLSearchParams(raw);
  const who = f.get("user_name") || "누군가";
  /* 이름만 받아 적고 id 는 버렸다. 이름으로는 ERP 사람을 찾을 수
     없어서 기안자가 늘 빈칸이 됐다. 영수증 답장 쪽은 id 로 찾아
     제대로 적고 있었는데 이 길만 안 했다. */
  const whoId = f.get("user_id") || "";
  const chId = f.get("channel_id") || "";
  const chName = f.get("channel_name") || "";
  let text = (f.get("text") || "").trim();
  let kind = kindOf(f.get("command") || "");
  if (!kind) {
    const [first, ...rest] = text.split(/\s+/);
    kind = kindOf(first);
    text = rest.join(" ");
  }
  if (kind === "expense") return await slashExpense(text, who, chId, chName, whoId);
  return ephemeral(
    "쓸 수 있는 것 — `지출`\n예) `/지출 교촌치킨 52000 스태프 야식 카드`\n" +
      "끝에 `카드` · `대납` · `현금` 을 붙이면 어떻게 결제했는지 같이 적힙니다.",
  );
}

/* 채널 목록. 행사에 채널을 손으로 받아 적게 하면 오타가 나고, 오타가
   나면 조용히 안 걸린다 — 「행사 없음」으로 들어와 버린다. 골라서 넣게 한다.
   봇 토큰은 여기 서버에만 둔다. 브라우저에 실으면 그 토큰으로 워크스페이스
   전체를 읽을 수 있다. */
/* 결재는 당사자 일이다. 채널에 다 뿌리면 남의 일이 하루 종일 흘러가고,
   그러다 자기 차례도 같이 흘려보낸다. 이메일로 슬랙 사람을 찾아 쪽지로 보낸다.
   못 찾으면 채널로 보낸다 — 조용히 사라지는 것보다 낫다. */
async function dmByEmail(mail: string, text: string) {
  if (!mail || !env("SLACK_BOT_TOKEN")) return false;
  const who: any = await slackApi("users.lookupByEmail", { email: mail });
  const uid = who?.user?.id;
  if (!uid) return false;
  const tok = env("SLACK_BOT_TOKEN");
  const r = await fetch(SLACK + "chat.postMessage", {
    method: "POST",
    headers: {
      authorization: `Bearer ${tok}`,
      "content-type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ channel: uid, text }),
  });
  const j = await r.json().catch(() => ({ ok: false }));
  return !!j?.ok;
}

async function slackChannels() {
  const tok = env("SLACK_BOT_TOKEN");
  if (!tok) {
    return { ok: false, error: "SLACK_BOT_TOKEN 이 없습니다" };
  }
  const rows: { id: string; name: string }[] = [];
  let cursor = "";
  /* 채널이 많으면 한 번에 다 안 준다. 커서를 따라간다. 다섯 바퀴면 충분하고,
     그래도 안 끝나면 거기서 멈춘다 — 끝없이 도는 것보다 낫다. */
  for (let i = 0; i < 5; i++) {
    const u = new URL("https://slack.com/api/conversations.list");
    u.searchParams.set("types", "public_channel,private_channel");
    u.searchParams.set("exclude_archived", "true");
    u.searchParams.set("limit", "200");
    if (cursor) u.searchParams.set("cursor", cursor);
    const r = await fetch(u, { headers: { authorization: `Bearer ${tok}` } });
    const j = await r.json().catch(() => ({}));
    if (!j?.ok) {
      return { ok: false, error: `슬랙이 거부했습니다 (${j?.error || r.status})` };
    }
    for (const c of j.channels || []) {
      if (c?.name) rows.push({ id: String(c.id), name: String(c.name) });
    }
    cursor = j.response_metadata?.next_cursor || "";
    if (!cursor) break;
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, rows };
}

/* ───────── 영수증을 올리면 지출결의서가 된다 ─────────
   슬래시 명령에는 파일을 붙일 수 없다. 슬랙이 그렇게 생겼다.
   그래서 사진을 올리면서 설명란에 「지출 교촌치킨 52000 스태프 야식」
   이라고 적게 한다. 손이 가는 건 같고 영수증이 같이 온다.

   영수증은 찍은 그 자리에서 붙어야 한다. 나중에 붙이려면 사진첩을
   뒤져야 하고, 그러면 안 붙는다. */

const SLACK = "https://slack.com/api/";
async function slackApi(method: string, q: Record<string, string> = {}) {
  const tok = env("SLACK_BOT_TOKEN");
  if (!tok) return { ok: false, error: "no_bot_token" } as any;
  const u = new URL(SLACK + method);
  for (const k of Object.keys(q)) u.searchParams.set(k, q[k]);
  const r = await fetch(u, { headers: { authorization: `Bearer ${tok}` } });
  return await r.json().catch(() => ({ ok: false, error: "bad_json" }));
}
async function slackPostMessage(channel: string, text: string, thread?: string) {
  const tok = env("SLACK_BOT_TOKEN");
  if (!tok) return;
  await fetch(SLACK + "chat.postMessage", {
    method: "POST",
    headers: {
      authorization: `Bearer ${tok}`,
      "content-type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ channel, text, thread_ts: thread }),
  }).catch(() => {});
}

/* 슬랙 사람 → ERP 계정. 이메일로 맞춘다. 이름은 같은 사람이 여러 꼴로
   적혀 있어서 못 믿는다. */
async function erpUidOf(slackUser: string) {
  if (!slackUser) return null;
  const info: any = await slackApi("users.info", { user: slackUser });
  const mail = String(info?.user?.profile?.email || "").trim().toLowerCase();
  if (!mail) return null;
  const r = await fetch(
    `${env("SUPABASE_URL")}/rest/v1/members?select=uid,email,name&email=eq.${
      encodeURIComponent(mail)
    }`,
    {
      headers: {
        apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
        authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
    },
  );
  if (!r.ok) return null;
  const rows = await r.json().catch(() => []);
  return rows?.[0] ? { uid: String(rows[0].uid), name: String(rows[0].name || "") } : null;
}

/* 명부에 적힌 그 사람 계좌. 대납은 돈이 그 사람한테 돌아가는 것이라
   받는사람도 계좌도 올린 사람 것이어야 한다. 명부에 없으면 빈 칸으로
   두고 슬랙 답장에 그렇게 적는다 — 조용히 비워 두면 회계가 스레드를
   거슬러 올라가 계좌를 손으로 찾게 된다. */
async function payInfoOf(uid: string) {
  if (!uid) return { bank: "", acct: "" };
  try {
    const rows = await docs("people");
    for (const r of rows) {
      const a = r.data as Record<string, any>;
      if (String(a?.uid || "") === uid) {
        return { bank: String(a?.bank || ""), acct: String(a?.acct || "") };
      }
    }
  } catch { /* 명부를 못 읽어도 지출은 올라가야 한다 */ }
  return { bank: "", acct: "" };
}

/* 회계 역할인 사람. config/roles 문서에 담겨 있다. */
/* 어디서 장부에 쓸 수 있는가.
   「봇이 있는 채널」이 아니라 「ERP 에서 연결한 채널」이다. 둘은 다르다.
   앞엣것은 슬랙에서 누가 초대만 해도 열리고, 뒤엣것은 ERP 관리자가
   행사에 채널을 적거나 지출 채널로 지정해야 열린다.
   쓰기 권한을 여는 열쇠는 ERP 안에 있어야 한다. */
async function cmdChannel() {
  try {
    const rows = await docs("config");
    return String((rows.find((r) => r.id === "slack")?.data as any)?.cmdCh || "");
  } catch {
    return "";
  }
}
function sameCh(a: string, b: string) {
  const n = (x: string) => String(x || "").trim().replace(/^#/, "").toLowerCase();
  return !!n(a) && n(a) === n(b);
}

async function accountingUid() {
  try {
    const rows = await docs("config");
    const map = (rows.find((r) => r.id === "roles")?.data as any)?.map || {};
    for (const uid of Object.keys(map)) if (map[uid] === "accounting") return uid;
  } catch { /* 역할을 못 읽어도 초안은 만들어야 한다 */ }
  return "";
}

/* 영수증을 보관함에 옮긴다. 슬랙 파일은 토큰이 있어야 열리므로
   ERP 에서 바로 보여줄 수 없다. 우리 쪽으로 복사해 둔다. */
async function copyReceipt(file: any, docId: string) {
  const url = file?.url_private_download || file?.url_private;
  if (!url) return null;
  /* 주소는 슬랙 것만 연다. 서명이 유일한 자물쇠인데, 그게 뚫리는 날
     이 줄이 없으면 우리 서버가 남의 심부름을 하게 된다. */
  try {
    const h = new URL(url).hostname;
    if (h !== "files.slack.com" && !h.endsWith(".slack.com")) return null;
  } catch {
    return null;
  }
  const tok = env("SLACK_BOT_TOKEN");
  const r = await fetch(url, { headers: { authorization: `Bearer ${tok}` } });
  if (!r.ok) return null;
  const buf = new Uint8Array(await r.arrayBuffer());
  if (!buf.length || buf.length > 15 * 1024 * 1024) return null;
  const type = String(file.mimetype || "application/octet-stream");
  const ext = String(file.filetype || "bin").toLowerCase().replace(/[^a-z0-9]/g, "")
    .slice(0, 5) || "bin";
  const path = `${docId}/${Date.now().toString(36)}${
    Math.random().toString(36).slice(2, 8)
  }.${ext}`;
  const up = await fetch(
    `${env("SUPABASE_URL")}/storage/v1/object/evidence/${path}`,
    {
      method: "POST",
      headers: {
        apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
        authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
        "content-type": type,
      },
      body: buf,
    },
  );
  if (!up.ok) return null;
  return {
    p: path,
    n: String(file.name || "영수증"),
    t: type,
    s: buf.length,
    by: "",
    at: new Date().toISOString(),
  };
}

/* 슬랙은 답이 늦으면 같은 사건을 다시 보낸다. 그대로 두면 지출결의서가
   두 장, 세 장 생긴다. 이미 만든 사건인지 먼저 본다. */
function alreadyMade(rows: { data: Record<string, any> }[], eventId: string) {
  return rows.some((r) => (r.data as any)?.fromSlack?.eventId === eventId);
}

/* 한 사람이 하루에 만들 수 있는 수를 묶어 둔다. 실수로 같은 글을 계속
   올리거나 누가 장난을 쳐도 장부가 쓰레기로 덮이지 않는다.
   막혀도 ERP 에서는 얼마든지 만들 수 있다 — 거기엔 사람이 있다. */
const SLACK_DAY_CAP = 20;
function madeTodayBy(rows: { data: Record<string, any> }[], slackUser: string) {
  const t = todayKST();
  return rows.filter((r) => {
    const f = (r.data as any)?.fromSlack;
    return f?.user === slackUser && String(f?.at || "").slice(0, 10) >= t;
  }).length;
}

async function receiptToExpense(ev: any, eventId: string) {
  const text = String(ev.text || "").replace(/^\s*\/?지출\s*/, "");
  const cut = stripOps(text);
  const pay = stripMethod(cut.text);
  const got = parseExpense(pay.text);
  if (!got || !got.payee) {
    await slackPostMessage(
      ev.channel,
      "금액을 못 읽었습니다. 설명을 `지출 교촌치킨 52000 스태프 야식` 처럼 적어주세요.\n" +
        "카드로 쓰셨으면 `카드`, 본인 돈으로 쓰셨으면 `대납`을 뒤에 붙여주세요.",
      ev.thread_ts || ev.ts,
    );
    return;
  }

  const rows = await docs("docs");
  if (alreadyMade(rows, eventId)) return;

  const info0: any = await slackApi("conversations.info", { channel: String(ev.channel || "") });
  const chName0 = String(info0?.channel?.name || "");
  const linked = await eventOfChannel(String(ev.channel || ""), chName0);
  const cmd = await cmdChannel();
  if (!linked && !sameCh(cmd, chName0) && !sameCh(cmd, String(ev.channel || ""))) {
    await slackPostMessage(
      ev.channel,
      "이 채널에서는 지출을 올릴 수 없습니다. 행사에 연결된 채널이나 지출 채널에서 올려주세요." +
        (cmd ? ` (지출 채널: ${cmd.startsWith("#") ? cmd : "#" + cmd})` : ""),
      ev.thread_ts || ev.ts,
    );
    return;
  }

  /* ERP 계정이 있는 사람만 만들 수 있다. 채널에는 ERP 를 안 쓰는 사람도
     있고, 그 사람 이름으로 장부에 줄이 생기면 누가 쓴 돈인지 알 수 없다.
     슬랙 채널 하나가 곧 장부 쓰기 권한이 되어서는 안 된다. */
  const me = await erpUidOf(String(ev.user || ""));
  if (!me) {
    await slackPostMessage(
      ev.channel,
      "ERP 계정을 찾지 못해 만들지 않았습니다. 슬랙 이메일과 ERP 로그인 이메일이 같아야 합니다.",
      ev.thread_ts || ev.ts,
    );
    return;
  }
  if (madeTodayBy(rows, String(ev.user || "")) >= SLACK_DAY_CAP) {
    await slackPostMessage(
      ev.channel,
      `오늘 슬랙으로 만든 지출결의서가 ${SLACK_DAY_CAP}건을 넘었습니다. 나머지는 ERP에서 만들어 주세요.`,
      ev.thread_ts || ev.ts,
    );
    return;
  }
  const acc = await accountingUid();
  const evt = cut.ops ? null : linked;
  const now = new Date().toISOString();
  const id = "d" + Date.now() + Math.floor(Math.random() * 1000);

  /* 기안자 본인이 1차, 회계가 협조. 올린 사람을 못 찾으면 결재선을
     비워 둔다 — 남의 이름으로 결재선을 세울 수는 없다. */
  const steps: any[] = [{ uid: me.uid, state: "pending", comment: "", at: "" }];
  if (acc && acc !== me.uid) {
    steps.push({ uid: acc, role: "coop", state: "pending", comment: "", at: "" });
  }

  const files: any[] = [];
  for (const f of (ev.files || []).slice(0, 3)) {
    const m = await copyReceipt(f, id);
    if (m) { m.by = me.uid; files.push(m); }
  }

  const body = {
    type: "expense",
    title: "지출결의서",
    no: "",
    date: todayKST(),
    eventId: evt?.id || "",
    account: "기타",
    method: pay.method,
    payee: got.payee,
    payeeBank: "",
    payeeAcct: "",
    dueDate: "",
    note: got.what || "",
    items: [{ name: got.what || got.payee, qty: 1, price: got.amt, note: "" }],
    pay: { state: "pending", at: "", by: "", memo: "" },
    files,
    steps,
    /* 결재선이 선 것만 올린다. 결재선 없는 「상신」은 아무 데도 못 가는
       문서를 만드는 일이다. */
    status: "submitted",
    drafter: me.uid,
    fromSlack: { user: String(ev.user || ""), eventId, at: now },
    createdAt: now,
    updatedAt: now,
  };

  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/docs`, {
    method: "POST",
    headers: {
      apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
      authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify({ collection: "docs", id, data: body, updated_at: now }),
  });
  if (!r.ok) {
    await slackPostMessage(ev.channel, `지출결의서를 못 만들었습니다 (${r.status})`,
      ev.thread_ts || ev.ts);
    return;
  }

  const L = [
    `:memo: *지출결의서* — ${got.payee} ${won(got.amt)}`,
    got.what || "",
    evt ? `*행사* ${evt.name}` : cut.ops ? "*사업* 운영비" : "",
    `*결제* ${METHOD_KO[pay.method] || pay.method}`,
    files.length ? `*영수증* ${files.length}장 붙였습니다` : "*영수증* 못 가져왔습니다",
    steps.length > 1
      ? `*결재선* ${me.name} (기안) → 회계 (협조)`
      : `*결재선* ${me.name} (기안)`,
    `:arrow_upper_right: <${docUrl(id)}|ERP에서 열기>`,
  ].filter(Boolean);
  await slackPostMessage(ev.channel, L.join("\n"), ev.thread_ts || ev.ts);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = new URL(req.url);

    /* 슬랙 슬래시 명령은 JSON 이 아니라 폼으로 온다. 그리고 서명을 보려면
       본문을 손대기 전의 날것 그대로 읽어야 한다. */
    const ctype = req.headers.get("content-type") || "";
    if (ctype.includes("application/x-www-form-urlencoded")) {
      const raw = await req.text();
      const ok = await slackSigned(
        raw,
        req.headers.get("x-slack-request-timestamp") || "",
        req.headers.get("x-slack-signature") || "",
      );
      if (!ok) return J({ ok: false, error: "서명이 맞지 않습니다" }, 401);
      return await slash(raw);
    }

    const raw = req.method === "POST" ? await req.text() : "";
    let body: any = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }

    /* 슬랙 사건(영수증 올리기)도 JSON 으로 온다. action 이 아니라 type 으로
       알아본다. 서명이 맞아야만 손댄다 — 문지기를 꺼 뒀으므로 이게 전부다. */
    if (body.type === "url_verification" || body.type === "event_callback") {
      const ok = await slackSigned(
        raw,
        req.headers.get("x-slack-request-timestamp") || "",
        req.headers.get("x-slack-signature") || "",
      );
      if (!ok) return J({ ok: false, error: "서명이 맞지 않습니다" }, 401);
      if (body.type === "url_verification") {
        return new Response(String(body.challenge || ""), {
          headers: { "content-type": "text/plain", ...CORS },
        });
      }
      const ev = body.event || {};
      /* 영수증이 없어도 받는다. 「사진이 있을 때만 된다」는 규칙은
         안 될 때 왜 안 되는지가 안 보인다 — 아무 일도 안 일어나니까.
         「지출로 시작하면 생긴다」 하나면 외울 게 없다. */
      const mine = ev.type === "message" &&
        /* 사진을 붙인 글은 subtype 이 file_share 로 온다. 그것도 받아야 한다.
           고친 글(message_changed)·지운 글은 거른다. */
        !ev.bot_id && (!ev.subtype || ev.subtype === "file_share") &&
        /^\s*\/?지출\s/.test(String(ev.text || ""));
      /* 슬랙은 3초 안에 200 을 못 받으면 같은 사건을 다시 보낸다.
         먼저 200 을 주고 뒤에서 일한다. 중복은 event_id 로 거른다. */
      if (mine) {
        const id = String(body.event_id || ev.ts || "");
        const job = receiptToExpense(ev, id).catch(() => {});
        /* 응답을 보내고 나면 보통 그 자리에서 일이 끊긴다. waitUntil 이
           「끝까지 돌려 달라」는 뜻이다. 없는 환경이면 그냥 기다린다 —
           느려서 슬랙이 한 번 더 보내더라도 event_id 로 걸러진다. */
        const rt = (globalThis as any).EdgeRuntime;
        if (rt?.waitUntil) rt.waitUntil(job);
        else await job;
      }
      return J({ ok: true });
    }

    const action = body.action || url.searchParams.get("action") || "notify";

    if (action === "digest") {
      /* 크론만 부를 수 있다. 아무나 부르면 하루에 백 번 울린다. */
      const key = body.key || url.searchParams.get("key") || "";
      if (!env("CRON_SECRET") || key !== env("CRON_SECRET")) {
        return J({ ok: false, error: "허가되지 않은 요청입니다" }, 401);
      }
      return J(await digest());
    }

    if (action === "nag") {
      /* 크론만 부를 수 있다. 아무나 부르면 하루에 백 번 울린다. */
      const key = body.key || url.searchParams.get("key") || "";
      if (!env("CRON_SECRET") || key !== env("CRON_SECRET")) {
        return J({ ok: false, error: "허가되지 않은 요청입니다" }, 401);
      }
      /* 밤과 주말에는 안 보낸다. 새벽 3시에 울리는 결재 독촉은
         일을 앞당기지 못하고 알림만 끄게 만든다. */
      const kn = new Date(Date.now() + 9 * 3600 * 1000);
      const kh = kn.getUTCHours(), kw = kn.getUTCDay();
      if (kw === 0 || kw === 6 || kh < 9 || kh > 19) {
        return J({ ok: true, skipped: "업무시간이 아닙니다" });
      }
      return J(await nag());
    }

    if (action === "test") {
      /* 「보낼 게 없습니다」 로는 웹후크 주소가 맞는지 알 수 없다.
         주소가 틀려도 조용히 ok 가 나온다. 그래서 한 줄을 실제로 쏴 본다. */
      const key = body.key || url.searchParams.get("key") || "";
      if (!env("CRON_SECRET") || key !== env("CRON_SECRET")) {
        return J({ ok: false, error: "허가되지 않은 요청입니다" }, 401);
      }
      return J(await postSlack(
        [
          ":satellite_antenna: *연결 시험* — 알림이 이 채널로 옵니다",
          "매일 아침 9시에 그날 챙길 것을 묶어서 보내드립니다.",
          `:arrow_upper_right: <${base()}|ERP 열기>`,
          foot(),
        ].join("\n"),
        !!body.money,
      ));
    }

    if (action === "channels") {
      /* 로그인한 사람만. notify 와 같은 자물쇠다. */
      const auth = req.headers.get("authorization") || "";
      if (!auth.startsWith("Bearer ")) {
        return J({ ok: false, error: "로그인이 필요합니다" }, 401);
      }
      const who = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, {
        headers: { authorization: auth, apikey: env("SUPABASE_SERVICE_ROLE_KEY") },
      });
      if (!who.ok) return J({ ok: false, error: "로그인이 만료되었습니다" }, 401);
      return J(await slackChannels());
    }

    if (action === "notify") {
      /* 로그인한 사람만. 토큰은 ERP 가 그대로 넘겨준다. */
      const auth = req.headers.get("authorization") || "";
      if (!auth.startsWith("Bearer ")) {
        return J({ ok: false, error: "로그인이 필요합니다" }, 401);
      }
      const who = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, {
        headers: { authorization: auth, apikey: env("SUPABASE_SERVICE_ROLE_KEY") },
      });
      if (!who.ok) return J({ ok: false, error: "로그인이 만료되었습니다" }, 401);

      const text = String(body.text || "").slice(0, 3500);
      if (!text) return J({ ok: false, error: "보낼 내용이 없습니다" }, 400);
      const to = String(body.to || "").trim();
      if (to && await dmByEmail(to, text)) return J({ ok: true, dm: true });
      /* 새 앱은 ch 로, 옛 앱은 money 로 말한다. 둘 다 받는다 —
         함수를 먼저 올리고 앱을 나중에 올려도 알림이 끊기지 않는다. */
      return J(await postSlack(text, String(body.ch || "") || !!body.money));
    }

    return J({ ok: false, error: `모르는 요청입니다: ${action}` }, 400);
  } catch (e) {
    return J({ ok: false, error: String(e?.message || e) }, 500);
  }
});
