BEGIN;

ALTER TABLE public.saioak
  ADD COLUMN balorazio_irizpideak jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN balorazio_puntuak jsonb NOT NULL DEFAULT '{}';

CREATE FUNCTION public.valid_session_rating(p_criteria jsonb,p_scores jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE v_item jsonb; v_ids text[]='{}'; v_key text; v_value jsonb;
BEGIN
 IF jsonb_typeof(p_criteria) IS DISTINCT FROM 'array' OR jsonb_array_length(p_criteria)>20
 OR jsonb_typeof(p_scores) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_criteria) LOOP
  IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(v_item))<>2 OR jsonb_typeof(v_item->'id') IS DISTINCT FROM 'string'
   OR COALESCE(v_item->>'id','')!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   OR (v_item->>'id')=ANY(v_ids) OR jsonb_typeof(v_item->'label') IS DISTINCT FROM 'string'
   OR length(btrim(v_item->>'label')) NOT BETWEEN 1 AND 120 OR v_item->>'label'<>btrim(v_item->>'label') THEN RETURN false; END IF;
  v_ids=array_append(v_ids,v_item->>'id');
 END LOOP;
 FOR v_key,v_value IN SELECT key,value FROM jsonb_each(p_scores) LOOP
  IF NOT v_key=ANY(v_ids) OR jsonb_typeof(v_value) IS DISTINCT FROM 'number' OR v_value::text!~'^[1-5]$' THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $$;

CREATE FUNCTION public.guard_session_rating() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NOT valid_session_rating(NEW.balorazio_irizpideak,'{}') THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Balorazio-irizpideak ez dira baliozkoak'; END IF;
 IF TG_OP='INSERT' THEN
  NEW.balorazio_puntuak='{}';
 ELSIF NEW.balorazio_irizpideak IS DISTINCT FROM OLD.balorazio_irizpideak THEN
  -- Keep scores only for unchanged criteria. Renaming a criterion starts it afresh.
  SELECT COALESCE(jsonb_object_agg(n->>'id',OLD.balorazio_puntuak->(n->>'id')),'{}') INTO NEW.balorazio_puntuak
   FROM jsonb_array_elements(NEW.balorazio_irizpideak)n
   WHERE OLD.balorazio_puntuak ? (n->>'id') AND EXISTS(
    SELECT 1 FROM jsonb_array_elements(OLD.balorazio_irizpideak)o WHERE o=n);
 END IF;
 IF NOT valid_session_rating(NEW.balorazio_irizpideak,NEW.balorazio_puntuak) THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Balorazioa ez da baliozkoa'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER session_rating_guard BEFORE INSERT OR UPDATE OF balorazio_irizpideak,balorazio_puntuak ON public.saioak
FOR EACH ROW EXECUTE FUNCTION public.guard_session_rating();

CREATE FUNCTION public.rate_team_session(p_user integer,p_team integer,p_session integer,
 p_criteria jsonb,p_expected jsonb,p_scores jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_session public.saioak%ROWTYPE;
BEGIN
 PERFORM 1 FROM team_memberships WHERE team_id=p_team AND user_id=p_user FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Team access required'; END IF;
 SELECT * INTO v_session FROM saioak WHERE id_saio=p_session AND id_taldea=p_team FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Training unavailable'; END IF;
 IF NOT valid_session_rating(p_criteria,p_scores) OR NOT valid_session_rating(p_criteria,p_expected) THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid rating'; END IF;
 IF v_session.balorazio_irizpideak IS DISTINCT FROM p_criteria THEN
  RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Criteria changed'; END IF;
 IF v_session.balorazio_puntuak IS NOT DISTINCT FROM p_scores THEN
  RETURN jsonb_build_object('ok',true,'session',to_jsonb(v_session)); END IF;
 IF v_session.balorazio_puntuak IS DISTINCT FROM p_expected THEN
  RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Rating changed'; END IF;
 UPDATE saioak SET balorazio_puntuak=p_scores WHERE id_saio=p_session RETURNING * INTO v_session;
 RETURN jsonb_build_object('ok',true,'session',to_jsonb(v_session));
END $$;
REVOKE ALL ON FUNCTION public.rate_team_session(integer,integer,integer,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rate_team_session(integer,integer,integer,jsonb,jsonb,jsonb) TO service_role;

-- Extend existing atomic transactions without changing their permission checks,
-- optimistic snapshots or idempotent offline-operation ledger.
DO $migration$
DECLARE v_original text; v_updated text; v_needle text;
BEGIN
 v_original=pg_get_functiondef('public.save_team_session(integer,integer,integer,boolean,jsonb,jsonb,jsonb)'::regprocedure);
 v_needle='  INSERT INTO public.saio_xehetasuna (id_saio, id_ariketa, ordena, iraupena_minutuak, taldea, aldaerak, paraleloa)';
 v_updated=replace(v_original,v_needle,$patch$
  UPDATE public.saioak SET balorazio_irizpideak=COALESCE(p_session->'balorazio_irizpideak',v_source.balorazio_irizpideak)
    WHERE id_saio=v_id AND id_taldea=p_team_id;
$patch$||v_needle);
 IF v_updated=v_original THEN RAISE EXCEPTION 'Session criteria patch did not match'; END IF;
 EXECUTE v_updated;
 v_original=pg_get_functiondef('public.commit_offline_operation(integer,integer,uuid,jsonb,jsonb)'::regprocedure);
 v_needle='    INSERT INTO public.saio_xehetasuna(id_saio,id_ariketa,ordena,iraupena_minutuak,taldea,aldaerak,paraleloa)';
 v_updated=replace(v_original,v_needle,$patch$
    UPDATE public.saioak SET balorazio_irizpideak=COALESCE(v_session->'balorazio_irizpideak','[]')
      WHERE id_saio=v_id AND id_taldea=p_team_id;
$patch$||v_needle);
 IF v_updated=v_original THEN RAISE EXCEPTION 'Offline criteria patch did not match'; END IF;
 EXECUTE v_updated;
 v_original=pg_get_functiondef('public.session_template_action(integer,integer,text,jsonb,jsonb)'::regprocedure);
 v_needle=' INSERT INTO saio_xehetasuna(id_saio,id_ariketa,ordena,iraupena_minutuak,taldea,aldaerak,paraleloa)';
 v_updated=replace(v_original,v_needle,$patch$
 UPDATE public.saioak SET balorazio_irizpideak=COALESCE(v_session->'balorazio_irizpideak',v_template.session->'balorazio_irizpideak','[]')
   WHERE id_saio=v_new_id AND id_taldea=p_team_id;
$patch$||v_needle);
 IF v_updated=v_original THEN RAISE EXCEPTION 'Template criteria patch did not match'; END IF;
 EXECUTE v_updated;
END $migration$;
NOTIFY pgrst,'reload schema';
COMMIT;
