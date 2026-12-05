BEGIN;
CREATE TABLE public.registration_ip_limits (
 ip_hash text PRIMARY KEY CHECK(ip_hash ~ '^[0-9a-f]{64}$'),
 successes timestamptz[] NOT NULL DEFAULT '{}'
  CHECK(cardinality(successes)<=2 AND array_position(successes,NULL) IS NULL),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX registration_ip_limits_expiry ON public.registration_ip_limits(updated_at);
ALTER TABLE public.registration_ip_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.registration_ip_limits FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.registration_ip_limits TO service_role;

CREATE FUNCTION public.register_account_limited(p_username text,p_password text,p_ip_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_now timestamptz; v_recent timestamptz[]; v_created boolean;
BEGIN
 IF p_ip_hash IS NULL OR p_ip_hash !~ '^[0-9a-f]{64}$'
  OR p_username IS NULL OR length(trim(p_username)) NOT BETWEEN 3 AND 200
  OR p_password IS NULL OR length(p_password) NOT BETWEEN 8 AND 1024 THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid registration input';
 END IF;
 -- One shared lock per IP covers the check, account creation and accounting.
 -- A concurrent request on another Edge instance cannot create a third account.
 INSERT INTO registration_ip_limits(ip_hash) VALUES(p_ip_hash) ON CONFLICT DO NOTHING;
 SELECT successes INTO v_recent FROM registration_ip_limits WHERE ip_hash=p_ip_hash FOR UPDATE;
 v_now=clock_timestamp();
 v_recent=ARRAY(SELECT stamp FROM unnest(v_recent) stamp WHERE stamp>v_now-interval '60 seconds' ORDER BY stamp);
 IF cardinality(v_recent)>=2 THEN
  RETURN jsonb_build_object('created',false,'reason','rate_limit',
   'retry_after',greatest(1,ceil(extract(epoch FROM v_recent[1]+interval '60 seconds'-v_now))::integer));
 END IF;
 v_created=public.registrar_usuario_7metro(p_username,p_password);
 IF v_created IS DISTINCT FROM true THEN
  RETURN jsonb_build_object('created',false,'reason','username_exists');
 END IF;
 UPDATE registration_ip_limits SET successes=array_append(v_recent,clock_timestamp()),updated_at=clock_timestamp() WHERE ip_hash=p_ip_hash;
 RETURN jsonb_build_object('created',true);
END $$;
REVOKE ALL ON FUNCTION public.register_account_limited(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_account_limited(text,text,text) TO service_role;

-- Empty/expired IP records carry no useful quota state after one day.
-- PGlite tests have no cron extension; the hosted project already has pg_cron.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
  PERFORM cron.schedule('7metro-registration-ip-cleanup','23 3 * * *',
   'DELETE FROM public.registration_ip_limits WHERE updated_at<now()-interval ''1 day''');
 END IF;
END $$;
COMMIT;
