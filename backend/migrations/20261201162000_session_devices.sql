BEGIN;
ALTER TABLE public.api_sessions ADD COLUMN session_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE public.api_sessions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.api_sessions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.api_sessions ADD COLUMN rotated_at timestamptz NOT NULL DEFAULT now()-interval '1 day';
ALTER TABLE public.api_sessions ADD COLUMN device_label text NOT NULL DEFAULT 'Gailu ezezaguna' CHECK(length(device_label)<=120);
CREATE TABLE public.api_session_aliases(
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 session_id uuid NOT NULL REFERENCES public.api_sessions(session_id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE INDEX api_session_aliases_expiry ON public.api_session_aliases(expires_at);
ALTER TABLE public.api_session_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_session_aliases FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.current_session_hash(p_hash text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT s.token_hash FROM api_sessions s WHERE s.expires_at>extract(epoch FROM now()) AND
  (s.token_hash=p_hash OR EXISTS(SELECT 1 FROM api_session_aliases a WHERE a.session_id=s.session_id AND a.token_hash=p_hash AND a.expires_at>now()))
$$;

-- Password-confirmation and push RPCs accept an in-flight predecessor only for
-- the same five-minute grace period, while preserving their own user checks.
DO $$ DECLARE r record;v_definition text;BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.update_account_credentials(integer,text,text,text,text,text)','p_session_hash'),
  ('public.account_deletion_action(integer,text,text,jsonb)','p_session_hash'),
  ('public.push_device_action(integer,text,text,text,jsonb)','p_session')
 ) x(signature,parameter) LOOP
  IF to_regprocedure(r.signature) IS NOT NULL THEN
   v_definition=replace(pg_get_functiondef(to_regprocedure(r.signature)),E'\r\n',E'\n');
   v_definition=regexp_replace(v_definition,E'\nBEGIN\n',E'\nBEGIN\n  '||r.parameter||' := public.current_session_hash('||r.parameter||E');\n');
   EXECUTE v_definition;
  END IF;
 END LOOP;
END $$;

CREATE FUNCTION public.clear_password_session_aliases() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 DELETE FROM api_session_aliases a USING api_sessions s WHERE a.session_id=s.session_id AND s.user_id=NEW.id_erabiltzailea;
 RETURN NULL;
END $$;
CREATE TRIGGER clear_password_session_aliases AFTER UPDATE OF pasahitza ON public.erabiltzaileak
 FOR EACH ROW WHEN(OLD.pasahitza IS DISTINCT FROM NEW.pasahitza) EXECUTE FUNCTION public.clear_password_session_aliases();

CREATE FUNCTION public.resolve_session(p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_row public.api_sessions%ROWTYPE;
BEGIN
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 SELECT s.* INTO v_row FROM api_sessions s WHERE s.expires_at>extract(epoch FROM now()) AND
  (s.token_hash=p_hash OR EXISTS(SELECT 1 FROM api_session_aliases a WHERE a.session_id=s.session_id AND a.token_hash=p_hash AND a.expires_at>now()));
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE api_sessions SET last_seen_at=now() WHERE session_id=v_row.session_id AND last_seen_at<now()-interval '10 minutes';
 RETURN jsonb_build_object('user_id',v_row.user_id,'session_id',v_row.session_id);
END $$;

CREATE FUNCTION public.session_device_action(p_hash text,p_action text,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_identity jsonb;v_row public.api_sessions%ROWTYPE;v_new text;v_target uuid;v_user integer;
BEGIN
 v_identity=public.resolve_session(p_hash);
 IF v_identity IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Session expired'; END IF;
 SELECT * INTO v_row FROM api_sessions WHERE session_id=(v_identity->>'session_id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Session expired'; END IF;
 v_user=v_row.user_id;
 CASE p_action
 WHEN 'session_list' THEN
  RETURN jsonb_build_object('ok',true,'sessions',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.session_id,
   'device',s.device_label,'created_at',s.created_at,'last_seen_at',s.last_seen_at,'current',s.session_id=v_row.session_id,
   'persistent',s.expires_at='Infinity'::double precision) ORDER BY s.last_seen_at DESC),'[]') FROM api_sessions s WHERE user_id=v_user AND expires_at>extract(epoch FROM now())));
 WHEN 'session_revoke' THEN
  v_target=(p_data->>'id')::uuid;
  DELETE FROM api_sessions WHERE session_id=v_target AND user_id=v_user;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Session unavailable'; END IF;
  RETURN jsonb_build_object('ok',true,'current',v_target=v_row.session_id);
 WHEN 'session_revoke_others' THEN
  DELETE FROM api_sessions WHERE user_id=v_user AND session_id<>v_row.session_id;
 WHEN 'pwa_logout' THEN
  DELETE FROM api_sessions WHERE session_id=v_row.session_id;
 WHEN 'session_rotate' THEN
  v_new=p_data->>'new_hash';
  IF v_new IS NULL OR v_new !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid rotation'; END IF;
  IF v_new=v_row.token_hash THEN RETURN jsonb_build_object('ok',true,'changed',true); END IF;
  IF v_row.rotated_at>now()-interval '1 day' AND v_row.token_hash=p_hash THEN RETURN jsonb_build_object('ok',true,'changed',false); END IF;
  IF v_row.token_hash<>p_hash THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Session changed'; END IF;
  -- The short alias covers in-flight requests and lost-response retries. It does
  -- not turn old bearer tokens into permanent alternative credentials.
  INSERT INTO api_session_aliases(token_hash,session_id,expires_at) VALUES(v_row.token_hash,v_row.session_id,now()+interval '5 minutes') ON CONFLICT DO NOTHING;
  UPDATE push_subscriptions SET session_hash=v_new WHERE session_hash=v_row.token_hash AND user_id=v_user;
  UPDATE api_sessions SET token_hash=v_new,rotated_at=now(),last_seen_at=now() WHERE session_id=v_row.session_id;
  DELETE FROM api_session_aliases WHERE expires_at<=now();
  RETURN jsonb_build_object('ok',true,'changed',true);
 ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid session action';
 END CASE;
 RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.current_session_hash(text),public.clear_password_session_aliases(),public.resolve_session(text),public.session_device_action(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_session(text),public.session_device_action(text,text,jsonb) TO service_role;
COMMIT;
