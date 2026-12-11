create table members (
  uid uuid primary key default gen_random_uuid(),
  email text not null,
  name text,
  role text not null default 'member',
  created_at timestamptz not null default now()
);
create unique index members_email on members(lower(email));
create table allowed_emails (email text primary key, note text, created_at timestamptz not null default now());
create table docs (
  collection text not null, id text not null, data jsonb not null,
  updated_at timestamptz not null default now(), updated_by uuid references members(uid),
  version bigint not null default 1, primary key(collection,id)
);
create table sessions (digest text primary key, uid uuid references members(uid) on delete cascade, expires timestamptz not null);
create table login_challenges (
  email text primary key, digest text not null, link_digest text not null unique,
  expires timestamptz not null, sent_at timestamptz not null default now(), attempts integer not null default 0
);
create table evidence (path text primary key, owner_uid uuid references members(uid), bytes bigint not null, content_type text not null);
create table slack_jobs (
  id text primary key, kind text not null, payload jsonb not null default '{}',
  available_at timestamptz not null default now(), done boolean not null default false, attempts integer not null default 0
);
create unique index slack_event_id on docs ((data->'fromSlack'->>'eventId'))
 where collection='docs' and data->'fromSlack'->>'eventId' is not null;
create function notify_erp_docs() returns trigger language plpgsql as $$
begin
  perform pg_notify('erp_docs',coalesce(new.collection,old.collection));
  return null;
end $$;
create trigger notify_docs after insert or update or delete on docs for each row execute function notify_erp_docs();
create table approval_history (
  sequence bigint generated always as identity primary key,
  doc_id text not null, previous_data jsonb not null, archived_at timestamptz not null default now()
);
create function archive_approval() returns trigger language plpgsql as $$
begin
  insert into approval_history(doc_id,previous_data) values(old.id,old.data);
  return new;
end $$;
create trigger save_approval_history before update on docs for each row
  when (old.collection='approvals' and old.data is distinct from new.data) execute function archive_approval();
create table google_identities (
  subject text primary key,
  uid uuid not null references members(uid) on delete cascade
);
