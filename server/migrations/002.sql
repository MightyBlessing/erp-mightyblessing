create or replace function notify_erp_docs() returns trigger language plpgsql as $$
begin
  perform pg_notify('erp_docs',json_build_array(coalesce(new.collection,old.collection),coalesce(new.id,old.id))::text);
  return null;
end $$;
