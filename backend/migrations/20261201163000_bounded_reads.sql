BEGIN;
CREATE TABLE public.api_request_limits(user_id integer NOT NULL,bucket text NOT NULL,window_start timestamptz NOT NULL,
 attempts integer NOT NULL,PRIMARY KEY(user_id,bucket));
ALTER TABLE public.api_request_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_request_limits FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.consume_api_quota(p_user integer,p_action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_bucket text;v_limit integer;v_start timestamptz;v_count integer;v_now timestamptz=clock_timestamp();
BEGIN
 IF p_action='sync' THEN v_bucket='sync';v_limit=30;
 ELSIF p_action IN('team_snapshot','pwa_snapshot') THEN v_bucket='legacy_snapshot';v_limit=12;
 ELSIF p_action IN('team_snapshot_page','account_get','teams_list','session_list','session_rotate','my_trainings','shared_trainings','friends_search','friends_list') THEN v_bucket='read';v_limit=600;
 ELSE v_bucket='write';v_limit=180; END IF;
 INSERT INTO api_request_limits VALUES(p_user,v_bucket,v_now,1) ON CONFLICT(user_id,bucket) DO UPDATE SET
  window_start=CASE WHEN api_request_limits.window_start<=v_now-interval '1 minute' THEN v_now ELSE api_request_limits.window_start END,
  attempts=CASE WHEN api_request_limits.window_start<=v_now-interval '1 minute' THEN 1 ELSE least(api_request_limits.attempts+1,v_limit+1) END
 RETURNING window_start,attempts INTO v_start,v_count;
 DELETE FROM api_request_limits WHERE window_start<v_now-interval '1 day';
 RETURN jsonb_build_object('allowed',v_count<=v_limit,'retry_after',CASE WHEN v_count<=v_limit THEN 0 ELSE greatest(1,ceil(extract(epoch FROM v_start+interval '1 minute'-v_now))::integer) END);
END $$;

CREATE FUNCTION public.team_snapshot_page(p_user integer,p_team integer,p_table text,p_after jsonb DEFAULT NULL,p_limit integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_table text=p_table;v_ids text[];v_where text;v_order text;v_cursor text='true';v_query text;
 v_row jsonb;v_rows jsonb='[]';v_last jsonb;v_next jsonb;v_bytes integer=0;v_more boolean=false;
 v_specs jsonb='{"taldeak":"id_taldea","ariketak":"id_ariketa","saio_reference_ariketak":"id_ariketa","jokalariak":"id_jokalaria","makrozikloak":"id_makro","progresioak":"id_progresio","partidak":"id_partida","txapelketak":"id_txapelketa","mikrozikloak":"id_mikroziklo","plangintzak":"id_plangintza","saioak":"id_saio","saio_xehetasuna":"id_xehetasuna","saio_bertaratzea":"id_bertaratzea","partida_jokalariak":"id_partida,id_jokalaria","partidu_zigorrak":"id_zigorra","partidu_jaurtiketak":"id_jaurtiketa","saio_plangintzak":"id_saio,id_plangintza","partida_plangintzak":"id_partida,id_plangintza","progresioak_has_ariketak":"progresioak_id_progresio,ariketak_id_ariketa","kategoriak_has_ariketak":"kategoriak_id_kategoria,ariketak_id_ariketa","kategoriak":"id_kategoria","tarteak":"id_tartea","mikro_motak":"id_mota"}';
BEGIN
 IF NOT public.team_permission(p_user,p_team) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Team access denied'; END IF;
 IF NOT v_specs ? p_table OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid page'; END IF;
 v_ids=string_to_array(v_specs->>p_table,',');
 IF p_after IS NOT NULL THEN
  IF jsonb_typeof(p_after) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(p_after))<>cardinality(v_ids)
   OR EXISTS(SELECT 1 FROM unnest(v_ids) k WHERE p_after->>k IS NULL OR p_after->>k !~ '^\d{1,10}$' OR (p_after->>k)::bigint>2147483647) THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid cursor'; END IF;
  SELECT '('||string_agg(format('r.%I',k),',')||')>('||string_agg(format('($3->>%L)::integer',k),',')||')' INTO v_cursor FROM unnest(v_ids) k;
 END IF;
 SELECT string_agg(format('r.%I',k),',') INTO v_order FROM unnest(v_ids) k;
 CASE p_table
 WHEN 'taldeak' THEN v_where='r.id_taldea=$2';
 WHEN 'ariketak' THEN v_where='r.id_erabiltzailea=$1';
 WHEN 'saio_reference_ariketak' THEN
  v_table='ariketak';v_where='EXISTS(SELECT 1 FROM public.saio_xehetasuna d JOIN public.saioak s USING(id_saio) WHERE d.id_ariketa=r.id_ariketa AND s.id_taldea=$2)';
 WHEN 'kategoriak' THEN v_where='EXISTS(SELECT 1 FROM public.user_categories c WHERE c.category_id=r.id_kategoria AND c.user_id=$1)';
 WHEN 'tarteak','mikro_motak' THEN v_where='true';
 WHEN 'saio_xehetasuna' THEN v_where='EXISTS(SELECT 1 FROM public.saioak s WHERE s.id_saio=r.id_saio AND s.id_taldea=$2)';
 WHEN 'saio_bertaratzea' THEN v_where='EXISTS(SELECT 1 FROM public.saioak s JOIN public.jokalariak j ON j.id_taldea=s.id_taldea WHERE s.id_saio=r.id_saio AND j.id_jokalaria=r.id_jokalaria AND s.id_taldea=$2)';
 WHEN 'partida_jokalariak','partidu_zigorrak','partidu_jaurtiketak' THEN
  v_where='EXISTS(SELECT 1 FROM public.partidak p WHERE p.id_partida=r.id_partida AND p.id_taldea=$2) AND (r.id_jokalaria IS NULL OR EXISTS(SELECT 1 FROM public.jokalariak j WHERE j.id_jokalaria=r.id_jokalaria AND j.id_taldea=$2))';
 WHEN 'saio_plangintzak' THEN v_where='EXISTS(SELECT 1 FROM public.saioak s JOIN public.plangintzak p ON p.id_taldea=s.id_taldea WHERE s.id_saio=r.id_saio AND p.id_plangintza=r.id_plangintza AND s.id_taldea=$2)';
 WHEN 'partida_plangintzak' THEN v_where='EXISTS(SELECT 1 FROM public.partidak s JOIN public.plangintzak p ON p.id_taldea=s.id_taldea WHERE s.id_partida=r.id_partida AND p.id_plangintza=r.id_plangintza AND s.id_taldea=$2)';
 WHEN 'progresioak_has_ariketak' THEN v_where='EXISTS(SELECT 1 FROM public.progresioak p WHERE p.id_progresio=r.progresioak_id_progresio AND p.id_taldea=$2)';
 WHEN 'kategoriak_has_ariketak' THEN v_where='EXISTS(SELECT 1 FROM public.ariketak a WHERE a.id_ariketa=r.ariketak_id_ariketa AND (a.id_erabiltzailea=$1 OR EXISTS(SELECT 1 FROM public.saio_xehetasuna d JOIN public.saioak s USING(id_saio) WHERE d.id_ariketa=a.id_ariketa AND s.id_taldea=$2)))';
 ELSE v_where='r.id_taldea=$2';
 END CASE;
 v_query=format('SELECT to_jsonb(r) FROM public.%I r WHERE (%s) AND (%s) ORDER BY %s LIMIT $4',v_table,v_where,v_cursor,v_order);
 FOR v_row IN EXECUTE v_query USING p_user,p_team,p_after,p_limit+1 LOOP
  IF jsonb_array_length(v_rows)>=p_limit OR (v_bytes+octet_length(v_row::text)>1048576 AND v_bytes>0) THEN v_more=true;EXIT; END IF;
  IF octet_length(v_row::text)>2097152 THEN RAISE EXCEPTION USING ERRCODE='54000',MESSAGE='Stored row too large'; END IF;
  v_rows=v_rows||jsonb_build_array(v_row);v_last=v_row;v_bytes=v_bytes+octet_length(v_row::text);
 END LOOP;
 IF v_more THEN SELECT jsonb_object_agg(k,v_last->k) INTO v_next FROM unnest(v_ids) k; END IF;
 RETURN jsonb_build_object('ok',true,'rows',v_rows,'next_after',v_next);
END $$;
REVOKE ALL ON FUNCTION public.consume_api_quota(integer,text),public.team_snapshot_page(integer,integer,text,jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_quota(integer,text),public.team_snapshot_page(integer,integer,text,jsonb,integer) TO service_role;
COMMIT;
