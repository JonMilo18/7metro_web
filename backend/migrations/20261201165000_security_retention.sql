BEGIN;
CREATE FUNCTION public.security_housekeeping() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 DELETE FROM security_events WHERE created_at<now()-interval '90 days';
 DELETE FROM api_session_aliases WHERE expires_at<=now();
 DELETE FROM api_request_limits WHERE window_start<now()-interval '1 day';
 DELETE FROM auth_attempt_limits WHERE window_start<now()-interval '1 day';
 DELETE FROM team_invitations WHERE expires_at<=now();
END $$;
REVOKE ALL ON FUNCTION public.security_housekeeping() FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='cron') THEN
  EXECUTE $sql$SELECT cron.schedule('7metro-security-cleanup','17 3 * * *','select public.security_housekeeping()')$sql$;
 END IF;
END $$;
COMMIT;
