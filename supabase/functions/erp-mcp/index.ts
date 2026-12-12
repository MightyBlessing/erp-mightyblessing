// 마이티블레싱 ERP — MCP 서버
//
// 왜 만드는가
//   2026-12-08 밤, 은구 기여도 정산을 지피티와 하면서 나온 말이다.
//     최현영  erp에 넣기만하면끝~~
//     최현영  @성현빈 mcp만들어주세요
//   판단은 이미 사람이 끝냈다. 남은 건 지피티가 뽑아준 사람별 금액을
//   ERP 정산표 칸에 손으로 옮겨 적는 일이다. 사람이 여덟 명이면
//   여덟 번 옮겨 적고, 옮겨 적다 한 칸 틀리면 아무도 모른다.
//   그 한 단계만 없앤다.
//
// 무엇을 안 하는가 — 이게 더 중요하다
//   승인·반려·지급 완료·장부 기록은 이 함수에 없다. 넣지 않는다.
//   돈이 실제로 나가는 자리를 토큰 쥔 쪽에 열어 주면, 회계 승인 →
//   팀원 과반 → 대표 최종결재 줄이 통째로 뜻을 잃는다.
//   여기서 쓸 수 있는 건 「작성중」인 정산표의 사례비 칸뿐이고,
//   상신은 사람이 ERP 에서 직접 누른다.
//
//   계산도 안 한다. 금액을 칸에 넣기만 하고, 예산 초과 시 전원 동일
//   비율 축소·대표 사례비 = 최고액·참가일수 × 일급·원천세 회사 부담은
//   ERP 가 그대로 다시 센다. 지피티가 계산을 틀려도 ERP 규칙이 이긴다.
//   (그래서 compute() 를 여기 한 벌 복사해 뒀다. 쓰기 전후로 무엇이
//    달라지는지 돌려주기 위한 것이지, 이 결과를 저장하지는 않는다.)
//
// 환경변수 (supabase secrets set)
//   MCP_TOKENS   토큰=메일주소 를 쉼표로 이은 것. 예:
//                "a1b2…=hyeonbin@mightyblessing.com,c3d4…=hyunyoung@mightyblessing.com"
//                메일로 members 테이블에서 uid 를 찾는다. 명부에 없는
//                메일이면 토큰이 맞아도 거절한다.
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY   (대시보드가 자동으로 넣어준다)
//
// 붙이는 쪽
//   claude mcp add --transport http erp https://<ref>.supabase.co/functions/v1/erp-mcp \
//     --header "Authorization: Bearer <내 토큰>"

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, apikey, mcp-protocol-version",
  "access-control-allow-methods": "POST, OPTIONS",
};

const env = (k: string) => Deno.env.get(k) ?? "";
const nowISO = () => new Date().toISOString();
const won = (n: number) => Math.round(n || 0).toLocaleString("ko-KR") + "원";

const J = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { "content-type": "application/json", ...CORS },
  });

/* ═══════════ 계산 — app/src/features/settle/compute.ts 와 같아야 한다 ═══════════
   저장하지 않는다. 「넣으면 어떻게 되는지」를 돌려주기 위해서만 쓴다.
   저쪽을 고치면 여기도 고친다. 어긋나면 ERP 화면 숫자가 맞고 여기가 틀린 것이다. */

const INC_RATE = 0.03;
const LOC_RATE = 0.003;
const WH_RATE = INC_RATE + LOC_RATE;

type Member = Record<string, unknown>;

function num(v: unknown, dflt = 0): number {
  if (v === undefined || v === null || v === "") return dflt;
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : dflt;
}

/* 일급은 하루마다 등급이 다르다 (2026-12-11 규정안).
   정상 15만 · 부분 10만 · 예외적 지원 5만. 셋업일과 당일을 각각
   산정하므로 한 사람이 정상 1일 + 부분 1일 일 수 있다.
   app/src/features/settle/compute.ts 와 같은 계산이다. */
function memberGrades(m: Member | null | undefined): [number, number, number] {
  if (!m) return [0, 0, 0];
  const g = (v: unknown) => Math.max(0, num(v, 0));
  const full = m.days !== undefined && m.days !== null && m.days !== ""
    ? g(m.days)
    : m.w
    ? 1
    : 0;
  return [full, g(m.d2), g(m.d3)];
}

function memberDays(m: Member | null | undefined): number {
  const [a, b, c] = memberGrades(m);
  return a + b + c;
}

function memberDayPay(
  m: Member | null | undefined,
  rates: [number, number, number],
): number {
  const [a, b, c] = memberGrades(m);
  return a * rates[0] + b * rates[1] + c * rates[2];
}

function memberFix(m: Member | null | undefined): number | null {
  if (!m) return null;
  if (m.fix === undefined || m.fix === null || String(m.fix).trim() === "") {
    return null;
  }
  return Math.max(0, num(m.fix, 0));
}

interface Calc {
  net: number; rate: number; ratio: number; cap: number;
  rate2: number; rate3: number; dayPay: number[];
  workedCount: number; dayTotal: number; fundBase: number;
  whBudget: number; payBudget: number; whTotal: number; costTotal: number;
  pool: number; days: number[]; alloc: number[]; capped: boolean[];
  anyCap: boolean; want: number[]; wantTotal: number; scale: number;
  scaled: boolean; over: boolean; prepTotal: number; leftover: number;
  payTotal: number;
}

function compute(ev: Record<string, unknown>): Calc {
  const net = ev.mode === "calc"
    ? num(ev.rev) - num(ev.opex) - num(ev.tax)
    : num(ev.net);

  const rate = num(ev.rate, 150000);
  const rate2 = num(ev.rate2, 100000);
  const rate3 = num(ev.rate3, 50000);
  const rates: [number, number, number] = [rate, rate2, rate3];
  const ratio = num(ev.ratio, 50) / 100;
  const cap = num(ev.cap, 300000);
  const unit = num(ev.unit, 10000) || 1;

  const ms = (ev.members as Member[]) ?? [];
  const dayList = ms.map(memberDays);
  const dayPay = ms.map((m) => memberDayPay(m, rates));
  const workedCount = dayList.reduce((a, b) => a + b, 0);
  const dayTotal = dayPay.reduce((a, b) => a + b, 0);
  const fundBase = Math.round(net * ratio);

  /* 예산은 103.3% 로 짠다 — 마블은 원천세를 떼지 않고 전액 보내고
     회사가 따로 신고한다. 그 3.3% 도 이 행사가 쓰는 돈이다. */
  const whBudget = fundBase - Math.round(fundBase / (1 + WH_RATE));
  const payBudget = fundBase - whBudget;

  let pool = payBudget - dayTotal;
  if (pool < 0) pool = 0;

  let alloc = ms.map((m) => {
    const v = memberFix(m);
    return v === null ? 0 : v;
  });

  const want = alloc.slice();
  const wantTotal = want.reduce((a, b) => a + b, 0);
  let scale = 1;
  if (wantTotal > pool && wantTotal > 0) {
    scale = pool / wantTotal;
    alloc = want.map((v) => Math.floor((v * scale) / unit) * unit);
  }
  const scaled = scale < 1;

  const capped = alloc.map((v) => v > cap);
  const prepTotal = alloc.reduce((a, b) => a + b, 0);

  const payTotal0 = dayTotal + prepTotal;
  let whTotal = 0;
  ms.forEach((_m, i) => {
    const a = dayPay[i] + num(alloc[i], 0);
    if (a <= 0) return;
    whTotal += Math.floor(a * INC_RATE) + Math.floor(a * LOC_RATE);
  });

  return {
    net, rate, rate2, rate3, ratio, cap, workedCount, dayTotal, fundBase,
    whBudget, payBudget, whTotal, costTotal: payTotal0 + whTotal,
    pool, days: dayList, dayPay, alloc, capped, anyCap: capped.some(Boolean),
    want, wantTotal, scale, scaled, over: prepTotal > pool,
    prepTotal, leftover: pool - prepTotal, payTotal: dayTotal + prepTotal,
  };
}

/* ═══════════ 데이터베이스 ═══════════ */

const SB_HEAD = () => ({
  apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
  authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
});

async function docs(collection: string) {
  const r = await fetch(
    `${env("SUPABASE_URL")}/rest/v1/docs?collection=eq.${collection}&select=id,data`,
    { headers: SB_HEAD() },
  );
  if (!r.ok) throw new Error(`${collection} 읽기 실패 ${r.status}`);
  return (await r.json()) as { id: string; data: Record<string, unknown> }[];
}

async function getDoc(collection: string, id: string) {
  const r = await fetch(
    `${env("SUPABASE_URL")}/rest/v1/docs?collection=eq.${collection}&id=eq.${
      encodeURIComponent(id)
    }&select=id,data`,
    { headers: SB_HEAD() },
  );
  if (!r.ok) throw new Error(`${collection}/${id} 읽기 실패 ${r.status}`);
  const rows = (await r.json()) as { id: string; data: Record<string, unknown> }[];
  return rows[0] ?? null;
}

async function putDoc(collection: string, id: string, data: Record<string, unknown>) {
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/docs`, {
    method: "POST",
    headers: {
      ...SB_HEAD(),
      "content-type": "application/json",
      prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({ collection, id, data, updated_at: nowISO() }),
  });
  if (!r.ok) throw new Error(`${collection}/${id} 저장 실패 ${r.status} ${await r.text()}`);
}

/* ═══════════ 누구인가 ═══════════ */

interface Who { uid: string; name: string; email: string }

/** 길이가 달라도 같은 시간이 걸리게 비교한다. 토큰을 한 글자씩
 *  떠보는 공격은 응답 시간 차이를 본다. */
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function emailForToken(tok: string): string | null {
  const raw = env("MCP_TOKENS").trim();
  if (!raw || !tok) return null;
  let hit: string | null = null;
  for (const pair of raw.split(",")) {
    const i = pair.indexOf("=");
    if (i < 1) continue;
    const t = pair.slice(0, i).trim();
    const mail = pair.slice(i + 1).trim();
    /* 찾았어도 끝까지 돈다 — 몇 번째에서 멈췄는지도 단서가 된다. */
    if (sameSecret(t, tok) && !hit) hit = mail;
  }
  return hit;
}

async function whoAmI(req: Request): Promise<Who | null> {
  const auth = req.headers.get("authorization") || "";
  const tok = auth.replace(/^Bearer\s+/i, "").trim();
  const mail = emailForToken(tok);
  if (!mail) return null;

  /* 토큰이 맞아도 명부에 없으면 거절한다. 사람이 나간 뒤 토큰만
     남아 있는 상태를 명부 한 줄 지우는 것으로 끊을 수 있어야 한다. */
  const r = await fetch(
    `${env("SUPABASE_URL")}/rest/v1/members?select=uid,name,email&email=eq.${
      encodeURIComponent(mail)
    }`,
    { headers: SB_HEAD() },
  );
  if (!r.ok) return null;
  const rows = (await r.json()) as Who[];
  const m = rows[0];
  if (!m?.uid) return null;
  return { uid: m.uid, name: m.name || "", email: m.email || mail };
}

/* ═══════════ 도구 ═══════════ */

const STATUS_KO: Record<string, string> = {
  draft: "작성중", submitted: "결재중", acct: "회계 확인중",
  team: "팀원 확인중", ceo: "대표 결재중", paid: "지급 완료",
  rejected: "반려",
};

function evSummary(id: string, d: Record<string, unknown>) {
  const ms = (d.members as Member[]) ?? [];
  const c = compute(d);
  return {
    eventId: id,
    name: String(d.name ?? ""),
    on: String(d.on ?? ""),
    status: String(d.status ?? "draft"),
    statusKo: STATUS_KO[String(d.status ?? "draft")] ?? String(d.status ?? ""),
    writable: String(d.status ?? "draft") === "draft",
    memberCount: ms.length,
    사례비예산: c.pool,
    적은금액합: c.wantTotal,
    실제사례비합: c.prepTotal,
    남은예산: c.leftover,
    /* compute() 의 over 는 축소를 거친 뒤 값을 보기 때문에 구조상
       참이 될 수 없다. 「넘었는가」는 축소 전 금액으로 봐야 한다. */
    예산초과: c.wantTotal > c.pool,
    전원축소됨: c.scaled,
  };
}

function detail(id: string, d: Record<string, unknown>) {
  const ms = (d.members as Member[]) ?? [];
  const c = compute(d);
  return {
    ...evSummary(id, d),
    재원: {
      방식: d.mode === "calc" ? "수입-운영비-세금으로 계산" : "잔여액 직접 입력",
      수입: num(d.rev), 운영비: num(d.opex), 세금: num(d.tax),
      잔여액: c.net,
      사례비비율퍼센트: c.ratio * 100,
      사례비재원: c.fundBase,
      "원천세몫(회사부담)": c.whBudget,
      나눠줄수있는돈: c.payBudget,
      "일급(정상·부분·예외)": `${c.rate} · ${c.rate2} · ${c.rate3}`,
      일수합: c.workedCount,
      당일일급합: c.dayTotal,
      준비사례비예산: c.pool,
      "1인상한": c.cap,
      배분단위: num(d.unit, 10000),
    },
    축소: c.scaled
      ? { 적용됨: true, 비율: Math.round(c.scale * 1000) / 1000,
          설명: "적은 금액의 합이 예산을 넘어 전원 같은 비율로 줄었습니다" }
      : { 적용됨: false },
    members: ms.map((m, i) => ({
      index: i,
      name: String(m.n ?? ""),
      pid: String(m.pid ?? ""),
      당일역할: String(m.r ?? ""),
      사전준비: String(m.p ?? ""),
      참가일수: c.days[i],
      일급등급: (() => {
        const [a, b, d] = memberGrades(ms[i]);
        const parts: string[] = [];
        if (a) parts.push(`정상 ${a}일`);
        if (b) parts.push(`부분 ${b}일`);
        if (d) parts.push(`예외 ${d}일`);
        return parts.join(" · ") || "참가 없음";
      })(),
      적은금액: memberFix(m),
      실제사례비: c.alloc[i],
      당일일급: c.dayPay[i],
      "지급액(세전)": c.dayPay[i] + c.alloc[i],
      상한초과: c.capped[i],
      memo: String(m.memo ?? ""),
    })),
    합계: {
      준비사례비: c.prepTotal, 당일일급: c.dayTotal,
      "지급총액(세전)": c.payTotal,
      "원천세(회사부담)": c.whTotal,
      행사가쓰는돈: c.costTotal,
      남은예산: c.leftover,
    },
  };
}

/** 이름이 조금 달라도 같은 사람으로 본다 — 「김 준철」, "김준철 " 같은 것. */
const norm = (s: string) => s.replace(/\s+/g, "").trim();

const TOOLS = [
  {
    name: "list_events",
    description:
      "행사 목록. 각 행사의 정산 상태와 사례비 예산·적힌 금액·남은 예산을 돌려준다. " +
      "writable 이 true 인 행사(작성중)만 draft_settlement 로 금액을 넣을 수 있다.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "행사 이름에 이 글자가 들어가는 것만. 비우면 전부." },
        onlyWritable: { type: "boolean", description: "작성중인 행사만 (기본 false)" },
      },
    },
  },
  {
    name: "get_settlement",
    description:
      "행사 하나의 정산표 전부 — 재원 설정, 사람별 참가일수·적은 금액·실제 사례비, " +
      "예산 초과 여부와 전원 축소 비율, 원천세. 금액을 넣기 전에 먼저 이걸로 예산을 본다.",
    inputSchema: {
      type: "object",
      properties: { eventId: { type: "string", description: "list_events 가 준 eventId" } },
      required: ["eventId"],
    },
  },
  {
    name: "list_payees",
    description:
      "정산표에 올라 있는 사람들의 이름과 index. draft_settlement 에 넘길 이름을 " +
      "맞춰 보기 위한 것이다.",
    inputSchema: {
      type: "object",
      properties: { eventId: { type: "string" } },
      required: ["eventId"],
    },
  },
  {
    name: "draft_settlement",
    description:
      "작성중인 정산표의 사례비 칸에 사람별 금액을 적는다. 초안까지만이다 — " +
      "상신·승인·지급은 하지 않고, 사람이 ERP 화면에서 직접 누른다. " +
      "사람을 더하거나 빼지 않고, 재원·비율·상한·일급 같은 설정은 건드리지 않는다. " +
      "쓰고 나면 ERP 규칙(예산 초과 시 전원 동일 비율 축소, 원천세 회사 부담)으로 " +
      "다시 센 결과를 돌려준다. 적은 금액이 그대로 나가지 않을 수 있다.",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string" },
        dryRun: {
          type: "boolean",
          description: "true 면 저장하지 않고 결과만 미리 본다 (기본 false)",
        },
        members: {
          type: "array",
          description: "고칠 사람만 넣으면 된다. 안 넣은 사람은 그대로 둔다.",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "정산표에 적힌 이름" },
              index: { type: "number", description: "이름 대신 쓸 수 있는 자리 번호" },
              fix: { type: "number", description: "사례비 금액(원). 0 이면 안 줌" },
              days: { type: "number", description: "참가일수. 안 넣으면 그대로 둔다" },
              memo: { type: "string", description: "비고. 왜 이 금액인지" },
            },
          },
        },
      },
      required: ["eventId", "members"],
    },
  },
] as const;

async function runTool(name: string, args: Record<string, unknown>, who: Who) {
  if (name === "list_events") {
    const q = norm(String(args.q ?? ""));
    const rows = await docs("events");
    let out = rows.map((r) => evSummary(r.id, r.data));
    if (q) out = out.filter((e) => norm(e.name).includes(q));
    if (args.onlyWritable) out = out.filter((e) => e.writable);
    out.sort((a, b) => (a.on < b.on ? 1 : -1));
    return { events: out };
  }

  if (name === "get_settlement") {
    const id = String(args.eventId ?? "");
    const row = await getDoc("events", id);
    if (!row) throw new Error(`그런 행사가 없습니다: ${id}. list_events 로 먼저 확인하세요.`);
    return detail(row.id, row.data);
  }

  if (name === "list_payees") {
    const id = String(args.eventId ?? "");
    const row = await getDoc("events", id);
    if (!row) throw new Error(`그런 행사가 없습니다: ${id}`);
    const ms = (row.data.members as Member[]) ?? [];
    return {
      eventId: id,
      name: String(row.data.name ?? ""),
      payees: ms.map((m, i) => ({
        index: i,
        name: String(m.n ?? ""),
        당일역할: String(m.r ?? ""),
        현재금액: memberFix(m),
      })),
    };
  }

  if (name === "draft_settlement") {
    const id = String(args.eventId ?? "");
    const row = await getDoc("events", id);
    if (!row) throw new Error(`그런 행사가 없습니다: ${id}`);

    const d = row.data;
    const st = String(d.status ?? "draft");

    /* ── 여기가 이 함수의 전부다 ──
       「작성중」이 아니면 손대지 않는다. 결재가 한 칸이라도 진행된
       정산표를 밖에서 고치면, 이미 승인한 사람은 자기가 본 것과
       다른 숫자에 도장을 찍은 게 된다. 돌려보내는 건 ERP 안에서
       사람이 할 일이지 토큰이 할 일이 아니다. */
    if (st !== "draft") {
      throw new Error(
        `이 정산은 「${STATUS_KO[st] ?? st}」 상태라 밖에서 고칠 수 없습니다. ` +
          `작성중인 정산표에만 금액을 넣습니다. 고쳐야 한다면 ERP에서 돌려보낸 뒤 다시 하세요.`,
      );
    }

    const ms = ((d.members as Member[]) ?? []).map((m) => ({ ...m }));
    if (!ms.length) throw new Error("이 행사에는 정산표에 올라온 사람이 없습니다.");

    const input = (args.members as Record<string, unknown>[]) ?? [];
    if (!Array.isArray(input) || !input.length) {
      throw new Error("고칠 사람을 하나도 안 넣으셨습니다.");
    }

    const before = compute(d);
    const changes: string[] = [];
    const seen = new Set<number>();

    for (const one of input) {
      let i = -1;
      if (one.index !== undefined && one.index !== null && one.index !== "") {
        i = Number(one.index);
        if (!Number.isInteger(i) || i < 0 || i >= ms.length) {
          throw new Error(`자리 번호 ${one.index} 는 이 정산표에 없습니다 (0~${ms.length - 1}).`);
        }
      } else {
        const want = norm(String(one.name ?? ""));
        if (!want) throw new Error("이름이나 자리 번호 중 하나는 있어야 합니다.");
        const hits = ms
          .map((m, k) => ({ k, n: norm(String(m.n ?? "")) }))
          .filter((x) => x.n === want);
        if (!hits.length) {
          throw new Error(
            `「${one.name}」 은 이 정산표에 없습니다. 올라온 사람: ` +
              ms.map((m) => String(m.n ?? "(이름없음)")).join(", "),
          );
        }
        if (hits.length > 1) {
          throw new Error(
            `「${one.name}」 이 ${hits.length} 명입니다. index 로 집어주세요 (${
              hits.map((h) => h.k).join(", ")
            }).`,
          );
        }
        i = hits[0].k;
      }

      if (seen.has(i)) {
        throw new Error(`${String(ms[i].n ?? i)} 가 두 번 들어왔습니다.`);
      }
      seen.add(i);

      const who2 = String(ms[i].n ?? `자리 ${i}`);

      if (one.fix !== undefined && one.fix !== null && one.fix !== "") {
        const v = Math.max(0, Math.round(num(one.fix)));
        const old = memberFix(ms[i]);
        ms[i].fix = v;
        if (old !== v) changes.push(`${who2} 사례비 ${old === null ? "—" : won(old)} → ${won(v)}`);
      }
      if (one.days !== undefined && one.days !== null && one.days !== "") {
        const v = Math.max(0, num(one.days));
        const old = memberDays(ms[i]);
        ms[i].days = v;
        delete ms[i].w; /* 옛 체크(w)가 남아 있으면 days 와 싸운다 */
        if (old !== v) changes.push(`${who2} 참가일수 ${old} → ${v}일`);
      }
      if (one.memo !== undefined && one.memo !== null) {
        ms[i].memo = String(one.memo);
      }
    }

    const next = { ...d, members: ms };
    const after = compute(next);

    const result = {
      eventId: id,
      name: String(d.name ?? ""),
      dryRun: Boolean(args.dryRun),
      saved: false,
      고친것: changes.length ? changes : ["바뀐 금액이 없습니다"],
      전: {
        적은금액합: before.wantTotal, 실제사례비합: before.prepTotal,
        남은예산: before.leftover, 예산초과: before.wantTotal > before.pool,
      },
      후: {
        적은금액합: after.wantTotal, 실제사례비합: after.prepTotal,
        남은예산: after.leftover, 예산초과: after.wantTotal > after.pool,
      },
      결과: detail(id, next),
      안내: [] as string[],
    };

    if (after.wantTotal > after.pool) {
      /* 넘겨도 상신이 막히지는 않는다. ERP 가 조용히 전원을 줄이고
         그대로 결재가 올라간다 (2026-12-09 확인). 막힌다고 적어 두면
         「안 막혔으니 괜찮은가 보다」로 읽히므로, 무슨 일이 실제로
         벌어지는지를 적는다. */
      result.안내.push(
        `적은 금액의 합(${won(after.wantTotal)})이 사례비 예산(${won(after.pool)})을 ` +
          `${won(after.wantTotal - after.pool)} 넘습니다. 상신은 막히지 않습니다 — ` +
          `대신 전원이 같은 비율(${
            Math.round(after.scale * 1000) / 10
          }%)로 줄어든 금액이 실제로 나갑니다. 적은 금액 그대로 나가지 않습니다.`,
      );
      result.안내.push(
        `줄어든 뒤 실제 지급 합계는 ${won(after.prepTotal)} 입니다. ` +
          `이게 의도한 금액이 아니면 금액을 줄이거나 ERP에서 재원·비율을 고쳐야 합니다.`,
      );
    }
    if (after.anyCap) {
      result.안내.push(`1인 상한(${won(after.cap)})을 넘는 사람이 있습니다.`);
    }
    result.안내.push(
      "초안까지만 들어갔습니다. 상신은 ERP 정산 화면에서 직접 눌러주세요 — " +
        "기안 → 회계 2명 검토 → 팀원 확인 → 대표 최종결재는 그대로입니다.",
    );

    if (args.dryRun) {
      result.안내.unshift("미리보기입니다. 저장하지 않았습니다.");
      return result;
    }

    /* 누가 밖에서 넣었는지 행사에 남긴다. 나중에 숫자가 이상할 때
       「ERP에서 적은 것」과 「MCP로 들어온 것」을 가를 수 있어야 한다. */
    next.mcpBy = who.uid;
    next.mcpByName = who.name;
    next.mcpAt = nowISO();
    next.updatedAt = nowISO();

    await putDoc("events", id, next);
    result.saved = true;
    return result;
  }

  throw new Error(`모르는 도구입니다: ${name}`);
}

/* ═══════════ MCP (JSON-RPC 2.0 over HTTP) ═══════════ */

const PROTOCOL = "2025-06-18";
const ok = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const err = (id: unknown, code: number, message: string) => ({
  jsonrpc: "2.0", id, error: { code, message },
});

async function rpc(msg: Record<string, unknown>, who: Who) {
  const id = msg.id;
  const method = String(msg.method ?? "");
  const params = (msg.params as Record<string, unknown>) ?? {};

  if (method === "initialize") {
    const want = String(params.protocolVersion ?? "");
    return ok(id, {
      protocolVersion: want || PROTOCOL,
      capabilities: { tools: {} },
      serverInfo: { name: "마이티블레싱 ERP", version: "1.0.0" },
      instructions:
        "행사 정산표를 읽고, 작성중인 정산표의 사례비 칸에 금액을 적는다. " +
        "승인·지급·장부는 여기서 할 수 없다 — ERP 화면에서 사람이 한다. " +
        `지금 붙은 사람: ${who.name || who.email}`,
    });
  }

  if (method === "ping") return ok(id, {});

  if (method === "tools/list") return ok(id, { tools: TOOLS });

  if (method === "tools/call") {
    const name = String(params.name ?? "");
    const args = (params.arguments as Record<string, unknown>) ?? {};
    try {
      const out = await runTool(name, args, who);
      return ok(id, {
        content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
        structuredContent: out,
        isError: false,
      });
    } catch (e) {
      /* 도구가 거절한 것은 프로토콜 오류가 아니라 결과다. 모델이
         읽고 다음 수를 정할 수 있게 isError 로 돌려준다. */
      return ok(id, {
        content: [{ type: "text", text: String((e as Error)?.message ?? e) }],
        isError: true,
      });
    }
  }

  return err(id, -32601, `지원하지 않는 메서드입니다: ${method}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  /* 서버가 먼저 말을 거는 일이 없다. SSE 통로는 열지 않는다. */
  if (req.method === "GET") {
    return J({ error: "POST 로 JSON-RPC 를 보내주세요" }, 405);
  }
  if (req.method !== "POST") return J({ error: "POST 만 받습니다" }, 405);

  if (!env("MCP_TOKENS")) {
    return J(err(null, -32000, "MCP_TOKENS 가 설정되어 있지 않습니다"), 500);
  }

  const who = await whoAmI(req);
  if (!who) {
    return new Response(
      JSON.stringify(err(null, -32001, "허가되지 않은 요청입니다")),
      {
        status: 401,
        headers: {
          "content-type": "application/json",
          "www-authenticate": "Bearer",
          ...CORS,
        },
      },
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return J(err(null, -32700, "JSON 이 아닙니다"), 400);
  }

  /* 알림(id 없음)은 답이 없다. 초기화 끝 신호가 여기로 온다. */
  const one = async (m: Record<string, unknown>) => {
    if (m.id === undefined || m.id === null) {
      return null;
    }
    try {
      return await rpc(m, who);
    } catch (e) {
      return err(m.id, -32603, String((e as Error)?.message ?? e));
    }
  };

  if (Array.isArray(body)) {
    const outs = (await Promise.all(
      body.map((m) => one(m as Record<string, unknown>)),
    )).filter(Boolean);
    return outs.length ? J(outs) : new Response(null, { status: 202, headers: CORS });
  }

  const out = await one(body as Record<string, unknown>);
  return out ? J(out) : new Response(null, { status: 202, headers: CORS });
});

/* 아래는 Deno 가 쓰지 않는다. 손으로 돌려보는 시험(test.ts)이
   계산과 이름 맞추기를 바깥에서 부를 수 있게 열어 둔 것이다. */
export { compute, runTool, rpc, emailForToken, norm, memberGrades };
