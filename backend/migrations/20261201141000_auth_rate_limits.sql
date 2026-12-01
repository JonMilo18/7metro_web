BEGIN;
CREATE TABLE public.auth_attempt_limits (
 scope text NOT NULL,
 subject_hash text NOT NULL CHECK(subject_hash ~ '^[0-9a-f]{64}$'),
 window_start timestamptz NOT NULL,
 attempts integer NOT NULL CHECK(attempts>0),
 PRIMARY KEY(scope,subject_hash)
);
CREATE INDEX auth_attempt_limits_expiry ON public.auth_attempt_limits(window_start);
ALTER TABLE public.auth_attempt_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_attempt_limits FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.auth_attempt_limits TO service_role;

-- Consume before password verification. Counters survive failed credentials,
-- concurrent requests, different Edge instances and application restarts.
CREATE FUNCTION public.consume_auth_attempt(p_account_hash text,p_network_hash text,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_now timestamptz=clock_timestamp(); v_scope text; v_hash text; v_limit integer;
 v_row public.auth_attempt_limits%ROWTYPE; v_retry integer=0;
BEGIN
 IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$'
  OR p_network_hash IS NULL OR p_network_hash !~ '^[0-9a-f]{64}$'
  OR p_action IS NULL OR p_action NOT IN ('login','register') THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid authentication limiter input';
 END IF;
 -- All requests take locks in this order; no stale read/check/write window.
 FOR v_scope,v_hash,v_limit IN SELECT * FROM (VALUES
  (p_action||':global',repeat('0',64),20000),
  (p_action||':account',p_account_hash,CASE WHEN p_action='login' THEN 10 ELSE 5 END),
  (p_action||':network',p_network_hash,CASE WHEN p_action='login' THEN 100 ELSE 20 END)
 ) AS limits(scope,hash,maximum) LOOP
  INSERT INTO auth_attempt_limits(scope,subject_hash,window_start,attempts) VALUES(v_scope,v_hash,v_now,1)
  ON CONFLICT(scope,subject_hash) DO UPDATE SET
   window_start=CASE WHEN auth_attempt_limits.window_start<=v_now-interval '15 minutes' THEN v_now ELSE auth_attempt_limits.window_start END,
   attempts=CASE WHEN auth_attempt_limits.window_start<=v_now-interval '15 minutes' THEN 1 ELSE least(auth_attempt_limits.attempts+1,v_limit+1) END
  RETURNING * INTO v_row;
  IF v_row.attempts>v_limit THEN v_retry=GREATEST(v_retry,ceil(extract(epoch FROM v_row.window_start+interval '15 minutes'-v_now))::integer); END IF;
 END LOOP;
 DELETE FROM auth_attempt_limits WHERE window_start<v_now-interval '1 day';
 RETURN jsonb_build_object('allowed',v_retry=0,'retry_after',v_retry);
END $$;
REVOKE ALL ON FUNCTION public.consume_auth_attempt(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_auth_attempt(text,text,text) TO service_role;
COMMIT;
