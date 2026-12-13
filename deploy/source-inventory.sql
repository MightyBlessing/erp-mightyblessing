-- Aggregate only. No auth identifiers, document contents, keys or cron commands.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '500ms';
SELECT current_setting('transaction_read_only') AS read_only,
       (SELECT count(*) FROM auth.users) AS auth_users,
       (SELECT count(*) FROM public.members) AS members,
       (SELECT count(*) FROM auth.users u LEFT JOIN public.members m ON m.uid=u.id WHERE m.uid IS NULL) AS missing_members,
       (SELECT count(*) FROM public.members WHERE nullif(trim(email),'') IS NULL) AS missing_emails,
       (SELECT count(*) FROM (SELECT lower(trim(email)) FROM public.members GROUP BY 1 HAVING count(*)>1) d) AS duplicate_emails,
       (SELECT count(*) FROM auth.identities WHERE provider='google') AS google_identities,
       (SELECT count(*) FROM public.allowed_emails) AS allowed_emails;
SELECT count(*) AS documents, count(*) FILTER(WHERE d.updated_by IS NOT NULL AND m.uid IS NULL) AS missing_authors
FROM public.docs d LEFT JOIN public.members m ON m.uid=d.updated_by;
SELECT count(*) AS files, coalesce(sum((metadata->>'size')::bigint),0) AS bytes,
       count(*) FILTER(WHERE o.name LIKE '\_provision/%') AS reserved_keys,
       count(*) FILTER(WHERE coalesce(owner::text,owner_id) IS NULL) AS without_owner,
       count(*) FILTER(WHERE coalesce(owner::text,owner_id) IS NOT NULL AND m.uid IS NULL) AS missing_owners
FROM storage.objects o LEFT JOIN public.members m ON m.uid::text=coalesce(o.owner::text,o.owner_id)
WHERE bucket_id='evidence';
ROLLBACK;
