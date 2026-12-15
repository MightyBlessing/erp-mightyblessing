-- 결재 기록은 본인 이름으로만, 제 역할의 도장만 찍는다.
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run 한 번.
-- 여러 번 실행해도 안전하다.
--
-- ───────────────────────────────────────────────────────────
-- ※ 이 파일이 docs_write 의 최종본이다
-- ───────────────────────────────────────────────────────────
-- profiles-guard.sql 과 ledger-guard.sql 의 조건을 전부 품고 있다.
-- 이걸 돌린 뒤에 그 두 파일을 다시 돌리면 같은 이름의 정책을 덮어써서
-- 여기서 건 보호가 조용히 사라진다. 앞으로는 이 파일만 돌린다.
--
-- ───────────────────────────────────────────────────────────
-- 왜 필요한가
-- ───────────────────────────────────────────────────────────
-- 결재 기록(approvals)에 남는 사람(uid)을 브라우저가 정해서 보낸다.
-- 지금 규칙은 로그인한 사람이면 아무 줄이나 쓰게 두므로, 팀원 누구나
-- 「대표가 최종결재했다」는 줄을 만들 수 있다.
--
-- 게다가 줄의 id 가 「행사__종류__사람」이라 같은 키에 덮어쓰기가 된다.
-- 조작해도 줄이 늘지 않으니 나중에 기록을 봐도 티가 안 난다.
--
-- 화면에서 단추를 가리는 것으로는 못 막는다. 화면은 막아도 데이터베이스가
-- 열려 있으면 막은 게 아니다.
--
-- ───────────────────────────────────────────────────────────
-- 돌리기 전에 알아둘 것
-- ───────────────────────────────────────────────────────────
-- 역할은 docs/config/roles 문서에서 온다. 화면이 승인 단추를 보여주는
-- 근거와 같은 곳이라, 화면에서 누를 수 있으면 여기서도 통과한다.
--
-- 다만 역할 지정이 빠진 사람이 있으면 그 사람 결재가 DB 에서 막힌다.
-- 12월 정산이 도는 중에 걸지 말고, 먼저 한 건을 올리기부터 지급까지
-- 끝까지 돌려 본 뒤에 건다.
--
-- 막히지 않는 것: 올리기(submit), 팀원 확인(confirm), 의견(note),
-- 돌려보내기(reject). 제 이름으로만 남으면 된다.
-- 막히는 것: 회계 승인(accounting), 대표 결재(ceo), 지급(paid).
--
-- ───────────────────────────────────────────────────────────
-- 정산 고치기도 같이 막는다
-- ───────────────────────────────────────────────────────────
-- 12/14 에 정한 규칙이 하나 더 있다 — 결재에 올라간 정산은 올린 사람과
-- 회계만 고친다. 이것도 화면에만 있었다. 자기 금액을 보러 들어온 팀원이
-- 그 자리에서 숫자를 바꿀 수 있다는 뜻이다.
--
-- 화면(edit.ts)과 같은 규칙으로 건다.
--   작성중  : 적은 사람, 관리자
--   결재중  : 적은 사람, 회계, 대표, 관리자 (대표는 돌려보내기 때문)
--   적은 사람이 안 남은 옛 행사는 막지 않는다 — 막으면 아무도 못 고친다.
--
-- 지급이 끝난 정산은 여기서 안 막는다. 화면이 이미 막고 있고, DB 에서까지
-- 막으면 이체일을 잘못 넣었을 때 아무도 손댈 수 없게 된다.

-- ───────────────────────────────────────────────────────────
-- 1. 나는 무슨 역할인가
-- ───────────────────────────────────────────────────────────
create or replace function public.my_role()
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select d.data -> 'map' ->> (auth.uid()::text)
       from public.docs d
      where d.collection = 'config' and d.id = 'roles'),
    'member');
$$;

-- ───────────────────────────────────────────────────────────
-- 2. 이 결재 기록을 내가 써도 되는가
-- ───────────────────────────────────────────────────────────
create or replace function public.approval_ok(rec jsonb)
returns boolean
language sql stable security definer set search_path = public
as $$
  select (rec ->> 'uid') = auth.uid()::text
     and case rec ->> 'kind'
           when 'accounting' then (public.my_role() = 'accounting' or public.is_admin())
           when 'ceo'        then (public.my_role() = 'ceo'        or public.is_admin())
           when 'paid'       then (public.my_role() = 'accounting' or public.is_admin())
           else true
         end;
$$;

-- ───────────────────────────────────────────────────────────
-- 3. 이 정산을 내가 고쳐도 되는가 (화면의 settleEditable 과 같게)
-- ───────────────────────────────────────────────────────────
create or replace function public.event_ok(rec jsonb)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(rec ->> 'createdBy', '') = ''          -- 적은 사람이 없는 옛 행사
      or (rec ->> 'createdBy') = auth.uid()::text        -- 올린 사람
      or public.is_admin()
      or (coalesce(rec ->> 'status', 'draft') <> 'draft' -- 결재에 올라간 뒤에는
          and (public.is_accounting()                    -- 회계와
               or public.my_role() = 'ceo'));            -- 대표(돌려보내기)
$$;

-- ───────────────────────────────────────────────────────────
-- 4. 쓰기 규칙을 다시 건다 (profiles · ledger · approvals · events 한 번에)
-- ───────────────────────────────────────────────────────────
drop policy if exists docs_write on public.docs;

create policy docs_write on public.docs
  for all to authenticated
  using (
        collection <> 'config'
    and (collection <> 'profiles' or id = auth.uid()::text)
    and (collection not in ('ledger','banks')
         or public.is_admin() or public.is_accounting())
    and (collection <> 'approvals' or public.approval_ok(data))
    and (collection <> 'events'    or public.event_ok(data))
  )
  with check (
        collection <> 'config'
    and (collection <> 'profiles' or id = auth.uid()::text)
    and (collection not in ('ledger','banks')
         or public.is_admin() or public.is_accounting())
    and (collection <> 'approvals' or public.approval_ok(data))
    and (collection <> 'events'    or public.event_ok(data))
  );

-- ───────────────────────────────────────────────────────────
-- 5. 확인
-- ───────────────────────────────────────────────────────────
-- 정책에 approvals 와 events 가 들어갔는지 본다.
select policyname, qual from pg_policies
where schemaname = 'public' and tablename = 'docs' and policyname = 'docs_write';

-- 역할 지정이 빠진 사람이 없는지 본다. members 에는 있는데 아래 목록에
-- 없는 사람은 결재를 못 누른다.
select m.name, m.email,
       coalesce(r.data -> 'map' ->> m.uid::text, '(없음)') as 역할
  from public.members m
  left join public.docs r
    on r.collection = 'config' and r.id = 'roles'
 order by 3, 1;

-- 로그인한 사람으로 흉내 내어 보려면 (SQL Editor 에는 로그인한 사람이
-- 없어서 auth.uid() 가 비어 있다 — 그냥 부르면 언제나 거짓이다):
--
--   begin;
--   select set_config('request.jwt.claims',
--     json_build_object('sub', '여기에 uid', 'role', 'authenticated')::text, true);
--   set local role authenticated;
--   select public.my_role(), public.is_admin();
--   rollback;
