BEGIN;
CREATE ROLE metro_push_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO metro_push_runtime;
GRANT CONNECT ON DATABASE postgres TO metro_push_runtime;
GRANT EXECUTE ON FUNCTION public.push_consume_wake(uuid,bigint),public.push_claim(integer),public.push_finish(bigint,uuid,integer) TO metro_push_runtime;
ALTER ROLE metro_push_runtime SET statement_timeout='15s';
ALTER ROLE metro_push_runtime SET idle_in_transaction_session_timeout='15s';
ALTER ROLE metro_push_runtime SET search_path='public';
-- No table privileges, role membership, DDL or unrestricted RPC access.
COMMIT;
