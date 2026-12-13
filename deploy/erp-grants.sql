-- Run as mb_erp_migrate after installing the schema. Repeat after migrations.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'mb_erp' OR current_user <> 'mb_erp_migrate'
  THEN RAISE EXCEPTION 'ERP migration role and database required';
  END IF;
END $$;
GRANT SELECT ON schema_versions TO mb_erp_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON members, allowed_emails, sessions,
  login_challenges, docs, evidence, slack_jobs, google_identities TO mb_erp_runtime;
GRANT SELECT, INSERT ON approval_history TO mb_erp_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO mb_erp_runtime;
COMMIT;
