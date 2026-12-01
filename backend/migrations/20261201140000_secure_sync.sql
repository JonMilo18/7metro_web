BEGIN;

-- Private helper: creator ownership never overrides revoked team membership.
CREATE FUNCTION public.sync_can_access(p_user integer,p_table text,p_id integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_column text; v_row jsonb;
BEGIN
 IF p_id IS NULL THEN RETURN true; END IF;
 v_column=CASE p_table WHEN 'taldeak' THEN 'id_taldea' WHEN 'ariketak' THEN 'id_ariketa'
  WHEN 'saioak' THEN 'id_saio' WHEN 'jokalariak' THEN 'id_jokalaria' WHEN 'partidak' THEN 'id_partida'
  WHEN 'plangintzak' THEN 'id_plangintza' WHEN 'makrozikloak' THEN 'id_makro'
  WHEN 'mikrozikloak' THEN 'id_mikroziklo' WHEN 'txapelketak' THEN 'id_txapelketa'
  WHEN 'progresioak' THEN 'id_progresio' END;
 IF v_column IS NULL THEN RETURN false; END IF;
 EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE %I=$1 FOR SHARE',p_table,v_column) INTO v_row USING p_id;
 IF v_row IS NULL THEN RETURN false; END IF;
 IF p_table='ariketak' THEN RETURN (v_row->>'id_erabiltzailea')::integer=p_user; END IF;
 IF p_table='taldeak' THEN
  RETURN EXISTS(SELECT 1 FROM team_memberships WHERE team_id=p_id AND user_id=p_user);
 END IF;
 IF v_row->>'id_taldea' IS NOT NULL THEN
  RETURN EXISTS(SELECT 1 FROM team_memberships WHERE team_id=(v_row->>'id_taldea')::integer AND user_id=p_user);
 END IF;
 RETURN COALESCE((v_row->>'id_erabiltzailea')::integer=p_user,false);
END $$;

CREATE FUNCTION public.sync_authorized_rows(p_user_id integer,p_tables jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 v_table text; v_ids text[]; v_row jsonb; v_old jsonb; v_effective jsonb; v_owned boolean;
 v_global boolean; v_where text; v_columns text; v_values text; v_updates text; v_count integer=0;
 v_key text; v_parent text; v_refs jsonb; v_skip boolean; v_team integer;
 v_specs jsonb='{"tarteak":"id_tartea","mikro_motak":"id_mota","taldeak":"id_taldea","ariketak":"id_ariketa","jokalariak":"id_jokalaria","makrozikloak":"id_makro","progresioak":"id_progresio","partidak":"id_partida","txapelketak":"id_txapelketa","mikrozikloak":"id_mikroziklo","plangintzak":"id_plangintza","saioak":"id_saio","saio_xehetasuna":"id_xehetasuna","saio_bertaratzea":"id_bertaratzea","partida_jokalariak":"id_partida,id_jokalaria","partidu_zigorrak":"id_zigorra","partidu_jaurtiketak":"id_jaurtiketa","saio_plangintzak":"id_saio,id_plangintza","partida_plangintzak":"id_partida,id_plangintza","progresioak_has_ariketak":"progresioak_id_progresio,ariketak_id_ariketa","kategoriak_has_ariketak":"kategoriak_id_kategoria,ariketak_id_ariketa"}';
 v_references jsonb='{"makrozikloak":{"id_plangintza":"plangintzak"},"mikrozikloak":{"id_makro":"makrozikloak"},"saioak":{"id_mikroziklo":"mikrozikloak","id_plangintza":"plangintzak"},"partidak":{"id_plangintza":"plangintzak"},"txapelketak":{"id_plangintza":"plangintzak"},"saio_xehetasuna":{"id_saio":"saioak","id_ariketa":"ariketak"},"saio_bertaratzea":{"id_saio":"saioak","id_jokalaria":"jokalariak"},"partida_jokalariak":{"id_partida":"partidak","id_jokalaria":"jokalariak"},"partidu_zigorrak":{"id_partida":"partidak","id_jokalaria":"jokalariak"},"partidu_jaurtiketak":{"id_partida":"partidak","id_jokalaria":"jokalariak"},"saio_plangintzak":{"id_saio":"saioak","id_plangintza":"plangintzak"},"partida_plangintzak":{"id_partida":"partidak","id_plangintza":"plangintzak"},"progresioak_has_ariketak":{"progresioak_id_progresio":"progresioak","ariketak_id_ariketa":"ariketak"},"kategoriak_has_ariketak":{"ariketak_id_ariketa":"ariketak"}}';
BEGIN
 IF p_user_id IS NULL OR NOT EXISTS(SELECT 1 FROM erabiltzaileak WHERE id_erabiltzailea=p_user_id)
  OR jsonb_typeof(p_tables) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid sync'; END IF;
 FOR v_table IN SELECT jsonb_object_keys(p_tables) LOOP
  IF NOT v_specs ? v_table OR jsonb_typeof(p_tables->v_table) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid sync table'; END IF;
  v_count=v_count+jsonb_array_length(p_tables->v_table);
 END LOOP;
 IF v_count>500 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Sync too large'; END IF;
 -- Removal and role changes wait until the entire write commits.
 PERFORM 1 FROM team_memberships WHERE user_id=p_user_id ORDER BY team_id FOR SHARE;
 FOREACH v_table IN ARRAY ARRAY['tarteak','mikro_motak','taldeak','ariketak','jokalariak','plangintzak','makrozikloak','progresioak','partidak','txapelketak','mikrozikloak','saioak',
  'saio_xehetasuna','saio_bertaratzea','partida_jokalariak','partidu_zigorrak','partidu_jaurtiketak','saio_plangintzak','partida_plangintzak','progresioak_has_ariketak','kategoriak_has_ariketak'] LOOP
  v_ids=string_to_array(v_specs->>v_table,',');
  v_global=v_table IN ('tarteak','mikro_motak');
  v_owned=v_table IN ('taldeak','ariketak','jokalariak','plangintzak','makrozikloak','progresioak','partidak','txapelketak','mikrozikloak','saioak');
  FOR v_row IN SELECT value FROM jsonb_array_elements(COALESCE(p_tables->v_table,'[]')) LOOP
   IF jsonb_typeof(v_row) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid row'; END IF;
   FOREACH v_key IN ARRAY v_ids LOOP
    IF v_row->>v_key IS NULL OR (v_row->>v_key)::integer<1 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid identifier'; END IF;
   END LOOP;
   SELECT string_agg(format('%I=($1->>%L)::integer',id,id),' AND ') INTO v_where FROM unnest(v_ids) id;
   EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE %s FOR UPDATE',v_table,v_where) INTO v_old USING v_row;
   IF v_owned THEN
    IF v_old IS NOT NULL THEN
     IF v_table='taldeak' THEN
      IF (v_old->>'id_erabiltzailea')::integer IS DISTINCT FROM p_user_id OR NOT EXISTS(
       SELECT 1 FROM team_memberships WHERE team_id=(v_old->>'id_taldea')::integer AND user_id=p_user_id AND role='owner'
      ) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Owner required'; END IF;
     ELSIF NOT COALESCE(public.sync_can_access(p_user_id,v_table,(v_row->>v_ids[1])::integer),false) THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Record access denied';
     END IF;
     -- Team transfer needs its own operation that moves dependent rows too.
     IF v_table<>'taldeak' AND v_old->>'id_taldea' IS NOT NULL AND v_row ? 'id_taldea'
      AND v_row->>'id_taldea' IS DISTINCT FROM v_old->>'id_taldea' THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Team reassignment denied';
     END IF;
     v_row=v_row||jsonb_build_object('id_erabiltzailea',v_old->'id_erabiltzailea');
    ELSE v_row=v_row||jsonb_build_object('id_erabiltzailea',p_user_id); END IF;
    IF v_table<>'taldeak' AND v_row->>'id_taldea' IS NOT NULL AND
      (v_old IS NULL OR v_old->>'id_taldea' IS DISTINCT FROM v_row->>'id_taldea') AND NOT EXISTS(
      SELECT 1 FROM team_memberships WHERE team_id=(v_row->>'id_taldea')::integer AND user_id=p_user_id
    ) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Destination team access denied'; END IF;
   END IF;
   v_refs=COALESCE(v_references->v_table,'{}'); v_skip=false;
   FOR v_key,v_parent IN SELECT key,value FROM jsonb_each_text(v_refs) LOOP
    IF v_old IS NOT NULL AND NOT COALESCE(public.sync_can_access(p_user_id,v_parent,(v_old->>v_key)::integer),false) THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Existing parent access denied';
    END IF;
    v_effective=COALESCE(v_old,'{}')||v_row;
    IF NOT COALESCE(public.sync_can_access(p_user_id,v_parent,(v_effective->>v_key)::integer),false) THEN
     IF v_owned THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Parent access denied'; END IF;
     -- Ignore inaccessible legacy relationships without writing them.
     v_skip=true;
    END IF;
   END LOOP;
   IF v_skip THEN CONTINUE; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_object_keys(v_row) k WHERE NOT EXISTS(
    SELECT 1 FROM pg_attribute a WHERE a.attrelid=format('public.%I',v_table)::regclass AND a.attname=k
     AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated='' AND a.attidentity<>'a'
   )) THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid column'; END IF;
   SELECT string_agg(format('%I',k),',' ORDER BY k),string_agg(format('r.%I',k),',' ORDER BY k),
    string_agg(format('%I=r.%I',k,k),',' ORDER BY k) INTO v_columns,v_values,v_updates FROM jsonb_object_keys(v_row) k;
   IF v_global THEN
    EXECUTE format('INSERT INTO public.%I(%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I,$1) r ON CONFLICT DO NOTHING',v_table,v_columns,v_values,v_table) USING v_row;
   ELSIF v_old IS NULL THEN
    -- A concurrent insert can only cause a unique violation, never overwrite a different owner's row.
    EXECUTE format('INSERT INTO public.%I(%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I,$1) r',v_table,v_columns,v_values,v_table) USING v_row;
   ELSE
    EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I,$1) r WHERE %s',v_table,v_updates,v_table,
      (SELECT string_agg(format('t.%I=r.%I',id,id),' AND ') FROM unnest(v_ids) id)) USING v_row;
   END IF;
   IF v_table='taldeak' AND v_old IS NULL THEN
    INSERT INTO team_memberships(team_id,user_id,role) VALUES((v_row->>'id_taldea')::integer,p_user_id,'owner');
   END IF;
  END LOOP;
 END LOOP;
 RETURN jsonb_build_object('ok',true);
END $$;

REVOKE ALL ON FUNCTION public.sync_can_access(integer,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.sync_authorized_rows(integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sync_authorized_rows(integer,jsonb) TO service_role;
COMMIT;
