-- One-time psql bootstrap, connected to the postgres maintenance database.
-- Leave both roles locked until login provisioning and the isolation audit.
\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() <> 'postgres' OR
     EXISTS (SELECT FROM pg_database WHERE datname = 'mb_erp') OR
     EXISTS (SELECT FROM pg_roles WHERE rolname IN ('mb_erp_migrate','mb_erp_runtime'))
  THEN RAISE EXCEPTION 'Wrong database or ERP resources already present. Stop and inspect.';
  END IF;
END $$;
CREATE DATABASE mb_erp TEMPLATE template0;
REVOKE ALL ON DATABASE mb_erp FROM PUBLIC;
\connect mb_erp
BEGIN;
CREATE ROLE mb_erp_migrate NOLOGIN NOCREATEDB NOCREATEROLE CONNECTION LIMIT 1;
CREATE ROLE mb_erp_runtime NOLOGIN NOCREATEDB NOCREATEROLE CONNECTION LIMIT 5;
ALTER ROLE mb_erp_runtime SET statement_timeout = '10s';
ALTER ROLE mb_erp_runtime SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE mb_erp_migrate SET lock_timeout = '5s';
GRANT CONNECT ON DATABASE mb_erp TO mb_erp_runtime, mb_erp_migrate;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO mb_erp_migrate;
GRANT USAGE ON SCHEMA public TO mb_erp_runtime;
COMMIT;
