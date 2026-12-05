BEGIN;

-- Uses the existing production quota table; also works in a clean test DB.
CREATE TABLE IF NOT EXISTS public.api_request_limits (
 user_id integer NOT NULL,
 bucket text NOT NULL,
 window_start timestamptz NOT NULL,
 attempts integer NOT NULL CHECK(attempts > 0),
 PRIMARY KEY(user_id,bucket)
);
CREATE INDEX IF NOT EXISTS api_request_limits_expiry ON public.api_request_limits(window_start);
ALTER TABLE public.api_request_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_request_limits FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.api_request_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_api_quota(p_user integer,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_now timestamptz=clock_timestamp(); v_bucket text; v_limit integer;
 v_scope text; v_maximum integer; v_start timestamptz; v_count integer; v_retry integer=0;
BEGIN
 IF p_user IS NULL OR p_user < 1 OR p_action IS NULL OR p_action !~ '^[a-z_]{1,60}$' THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid API quota input';
 END IF;
 CASE
 WHEN p_action='sync' THEN v_bucket='sync';v_limit=10;
 WHEN p_action IN('team_snapshot','pwa_snapshot') THEN v_bucket='legacy_snapshot';v_limit=6;
 WHEN p_action='team_snapshot_page' THEN v_bucket='page';v_limit=480;
 WHEN p_action='friends_search' THEN v_bucket='search';v_limit=30;
 WHEN p_action='push_test' THEN v_bucket='push_test';v_limit=3;
 WHEN p_action IN('exercise_share','exercise_share_many','training_share','team_invite','portal_invite','friend_add')
  THEN v_bucket='share';v_limit=20;
 WHEN p_action IN('portal_coach_snapshot','portal_player_snapshot','player_stats_get','weekly_training_publish')
  THEN v_bucket='heavy';v_limit=20;
 WHEN p_action IN('account_get','account_delete_preview','teams_list','team_members','team_invitations',
  'session_list','session_rotate','my_trainings','shared_trainings','friends_list','my_exercises','shared_exercises',
  'pwa_get_session','pwa_get_exercise','session_template_list','session_template_get',
  'player_stats_settings','player_stats_status','inbox_list','inbox_count','push_status','push_resolve',
  'weekly_training_get','portal_bootstrap') THEN v_bucket='read';v_limit=180;
 ELSE v_bucket='write';v_limit=90;
 END CASE;

 -- Always acquire the shared user row first. Parallel requests and different
 -- devices cannot spend the same remaining allowance or evade it by switching
 -- actions. Check before any business read/write; no partial mutation on 429.
 FOR v_scope,v_maximum IN SELECT * FROM (VALUES ('total',600),(v_bucket,v_limit)) limits(bucket,maximum) LOOP
  INSERT INTO api_request_limits(user_id,bucket,window_start,attempts) VALUES(p_user,v_scope,v_now,1)
  ON CONFLICT(user_id,bucket) DO UPDATE SET
   window_start=CASE WHEN api_request_limits.window_start<=v_now-interval '1 minute' THEN v_now ELSE api_request_limits.window_start END,
   attempts=CASE WHEN api_request_limits.window_start<=v_now-interval '1 minute' THEN 1 ELSE least(api_request_limits.attempts+1,v_maximum+1) END
  RETURNING window_start,attempts INTO v_start,v_count;
  IF v_count>v_maximum THEN
   v_retry=greatest(1,ceil(extract(epoch FROM v_start+interval '1 minute'-v_now))::integer);
   EXIT;
  END IF;
 END LOOP;
 -- Existing security_housekeeping removes expired counters daily. Do not
 -- scan/delete the quota table on every normal read.
 RETURN jsonb_build_object('allowed',v_retry=0,'retry_after',v_retry);
END $$;
REVOKE ALL ON FUNCTION public.consume_api_quota(integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_quota(integer,text) TO service_role;

-- These tables already have RLS and no client policies in this application.
-- Require the authenticated Edge API even if a future policy is added.
DO $$
DECLARE v_table text;
BEGIN
 FOREACH v_table IN ARRAY ARRAY['erabiltzaileak','taldeak','ariketak','jokalariak','kategoriak',
  'kategoriak_has_ariketak','makrozikloak','mikro_motak','mikrozikloak','partida_jokalariak',
  'partida_plangintzak','partidak','partidu_jaurtiketak','partidu_zigorrak','plangintzak',
  'progresioak','progresioak_has_ariketak','saio_bertaratzea','saio_plangintzak','saio_xehetasuna',
  'saioak','tarteak','txapelketak'] LOOP
  IF to_regclass(format('public.%I',v_table)) IS NOT NULL THEN
   EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated',v_table);
  END IF;
 END LOOP;
END $$;

-- Explicit bounds for Data API requests made with the backend role. Scheduled
-- maintenance and migrations use their own roles and retain their settings.
ALTER ROLE service_role SET statement_timeout='8s';
ALTER ROLE service_role SET lock_timeout='3s';
NOTIFY pgrst,'reload config';
COMMIT;
