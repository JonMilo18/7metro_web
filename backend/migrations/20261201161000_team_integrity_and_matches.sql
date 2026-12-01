BEGIN;

-- Exercise references deliberately remain account based: team trainings may
-- legitimately contain another coach's shared exercise.
CREATE FUNCTION public.enforce_same_team_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_row jsonb=to_jsonb(NEW);v_left integer;v_right integer;v_left_id integer;v_right_id integer;
BEGIN
 v_left_id=(v_row->>TG_ARGV[1])::integer;v_right_id=(v_row->>TG_ARGV[3])::integer;
 IF v_left_id IS NULL OR v_right_id IS NULL THEN RETURN NEW; END IF;
 IF TG_ARGV[0]='self' THEN v_left=v_left_id;
 ELSE EXECUTE format('SELECT id_taldea FROM public.%I WHERE %I=$1 FOR SHARE',TG_ARGV[0],TG_ARGV[1]) INTO v_left USING v_left_id; END IF;
 EXECUTE format('SELECT id_taldea FROM public.%I WHERE %I=$1 FOR SHARE',TG_ARGV[2],TG_ARGV[3]) INTO v_right USING v_right_id;
 IF v_left IS DISTINCT FROM v_right THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Lotutako erregistroek talde berekoak izan behar dute'; END IF;
 RETURN NEW;
END $$;

DO $$ DECLARE r record;BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('partida_jokalariak','partidak','id_partida','jokalariak','id_jokalaria'),
  ('partidu_zigorrak','partidak','id_partida','jokalariak','id_jokalaria'),
  ('partidu_jaurtiketak','partidak','id_partida','jokalariak','id_jokalaria'),
  ('saio_bertaratzea','saioak','id_saio','jokalariak','id_jokalaria'),
  ('saio_plangintzak','saioak','id_saio','plangintzak','id_plangintza'),
  ('partida_plangintzak','partidak','id_partida','plangintzak','id_plangintza'),
  ('makrozikloak','self','id_taldea','plangintzak','id_plangintza'),
  ('mikrozikloak','self','id_taldea','makrozikloak','id_makro'),
  ('saioak','self','id_taldea','mikrozikloak','id_mikroziklo'),
  ('saioak','self','id_taldea','plangintzak','id_plangintza'),
  ('partidak','self','id_taldea','plangintzak','id_plangintza'),
  ('txapelketak','self','id_taldea','plangintzak','id_plangintza')
 ) x(child,left_table,left_column,right_table,right_column) LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I,%I ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_same_team_link(%L,%L,%L,%L)',
   'same_team_'||r.right_column,r.left_column,r.right_column,r.child,r.left_table,r.left_column,r.right_table,r.right_column);
 END LOOP;
END $$;

-- Detect team changes to a parent too, including legacy NULL-to-team assignments.
CREATE VIEW public.security_team_links AS
 SELECT 'partidak'::text left_table,p.id_partida left_id,p.id_taldea left_team,'jokalariak'::text right_table,j.id_jokalaria right_id,j.id_taldea right_team
 FROM partida_jokalariak c JOIN partidak p USING(id_partida) JOIN jokalariak j USING(id_jokalaria)
 UNION ALL SELECT 'partidak',p.id_partida,p.id_taldea,'jokalariak',j.id_jokalaria,j.id_taldea FROM partidu_zigorrak c JOIN partidak p USING(id_partida) JOIN jokalariak j USING(id_jokalaria)
 UNION ALL SELECT 'partidak',p.id_partida,p.id_taldea,'jokalariak',j.id_jokalaria,j.id_taldea FROM partidu_jaurtiketak c JOIN partidak p USING(id_partida) JOIN jokalariak j USING(id_jokalaria)
 UNION ALL SELECT 'saioak',s.id_saio,s.id_taldea,'jokalariak',j.id_jokalaria,j.id_taldea FROM saio_bertaratzea c JOIN saioak s USING(id_saio) JOIN jokalariak j USING(id_jokalaria)
 UNION ALL SELECT 'saioak',s.id_saio,s.id_taldea,'plangintzak',p.id_plangintza,p.id_taldea FROM saio_plangintzak c JOIN saioak s USING(id_saio) JOIN plangintzak p ON p.id_plangintza=c.id_plangintza
 UNION ALL SELECT 'partidak',s.id_partida,s.id_taldea,'plangintzak',p.id_plangintza,p.id_taldea FROM partida_plangintzak c JOIN partidak s USING(id_partida) JOIN plangintzak p ON p.id_plangintza=c.id_plangintza
 UNION ALL SELECT 'makrozikloak',s.id_makro,s.id_taldea,'plangintzak',p.id_plangintza,p.id_taldea FROM makrozikloak s JOIN plangintzak p USING(id_plangintza)
 UNION ALL SELECT 'mikrozikloak',s.id_mikroziklo,s.id_taldea,'makrozikloak',p.id_makro,p.id_taldea FROM mikrozikloak s JOIN makrozikloak p USING(id_makro)
 UNION ALL SELECT 'saioak',s.id_saio,s.id_taldea,'mikrozikloak',p.id_mikroziklo,p.id_taldea FROM saioak s JOIN mikrozikloak p USING(id_mikroziklo)
 UNION ALL SELECT 'saioak',s.id_saio,s.id_taldea,'plangintzak',p.id_plangintza,p.id_taldea FROM saioak s JOIN plangintzak p USING(id_plangintza)
 UNION ALL SELECT 'partidak',s.id_partida,s.id_taldea,'plangintzak',p.id_plangintza,p.id_taldea FROM partidak s JOIN plangintzak p USING(id_plangintza)
 UNION ALL SELECT 'txapelketak',s.id_txapelketa,s.id_taldea,'plangintzak',p.id_plangintza,p.id_taldea FROM txapelketak s JOIN plangintzak p USING(id_plangintza);
REVOKE ALL ON public.security_team_links FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.validate_changed_team_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_id integer=(to_jsonb(NEW)->>TG_ARGV[0])::integer;
BEGIN
 IF EXISTS(SELECT 1 FROM security_team_links WHERE
  ((left_table=TG_TABLE_NAME AND left_id=v_id) OR (right_table=TG_TABLE_NAME AND right_id=v_id)) AND left_team IS DISTINCT FROM right_team) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Lotutako erregistroek talde berekoak izan behar dute';
 END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE r record;BEGIN
 FOR r IN SELECT * FROM (VALUES('partidak','id_partida'),('jokalariak','id_jokalaria'),('saioak','id_saio'),('plangintzak','id_plangintza'),
  ('makrozikloak','id_makro'),('mikrozikloak','id_mikroziklo'),('txapelketak','id_txapelketa')) x(tab,col) LOOP
  EXECUTE format('CREATE CONSTRAINT TRIGGER validate_changed_team_parent AFTER UPDATE ON public.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(OLD.id_taldea IS DISTINCT FROM NEW.id_taldea) EXECUTE FUNCTION public.validate_changed_team_parent(%L)',r.tab,r.col);
 END LOOP;
END $$;

CREATE FUNCTION public.save_team_match(p_user integer,p_team integer,p_match integer,p_score jsonb,p_players jsonb,p_unplayed jsonb,p_sanctions jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.team_permission(p_user,p_team) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Team access denied'; END IF;
 PERFORM 1 FROM partidak WHERE id_partida=p_match AND id_taldea=p_team FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Match unavailable'; END IF;
 IF jsonb_typeof(p_score) IS DISTINCT FROM 'object' OR jsonb_typeof(p_players) IS DISTINCT FROM 'array'
  OR jsonb_typeof(p_unplayed) IS DISTINCT FROM 'array' OR jsonb_typeof(p_sanctions) IS DISTINCT FROM 'array'
  OR jsonb_array_length(p_players)>500 OR jsonb_array_length(p_unplayed)>500 OR jsonb_array_length(p_sanctions)>2000
  OR COALESCE((p_score->>'emaitza_geurea')::integer,-1) NOT BETWEEN 0 AND 999 OR COALESCE((p_score->>'emaitza_aurkaria')::integer,-1) NOT BETWEEN 0 AND 999
  OR (p_score ? 'lekua' AND p_score->>'lekua' NOT IN ('Etxean','Kanpoan')) THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid match data'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_players) p(id_jokalaria integer,golak integer,jaurtiketak integer)
  WHERE p.golak IS NULL OR p.golak NOT BETWEEN 0 AND 999 OR p.jaurtiketak IS NULL OR p.jaurtiketak NOT BETWEEN p.golak AND 999 OR
   NOT EXISTS(SELECT 1 FROM jokalariak j WHERE j.id_jokalaria=p.id_jokalaria AND j.id_taldea=p_team)) OR
  EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_unplayed) p WHERE NOT EXISTS(SELECT 1 FROM jokalariak j WHERE j.id_jokalaria=p::integer AND j.id_taldea=p_team)) OR
  EXISTS(SELECT 1 FROM jsonb_to_recordset(p_sanctions) s(id_jokalaria integer,mota text) WHERE s.mota IS NULL OR s.mota NOT IN ('horia','2min','gorria','urdina') OR
   NOT EXISTS(SELECT 1 FROM jokalariak j WHERE j.id_jokalaria=s.id_jokalaria AND j.id_taldea=p_team)) THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid team player'; END IF;
 UPDATE partidak SET emaitza_geurea=(p_score->>'emaitza_geurea')::integer,emaitza_aurkaria=(p_score->>'emaitza_aurkaria')::integer,
  lekua=CASE WHEN p_score ? 'lekua' THEN p_score->>'lekua' ELSE lekua END WHERE id_partida=p_match;
 INSERT INTO partida_jokalariak(id_partida,id_jokalaria,golak,jaurtiketak)
  SELECT p_match,id_jokalaria,golak,jaurtiketak FROM jsonb_to_recordset(p_players) p(id_jokalaria integer,golak integer,jaurtiketak integer)
  ON CONFLICT(id_partida,id_jokalaria) DO UPDATE SET golak=EXCLUDED.golak,jaurtiketak=EXCLUDED.jaurtiketak;
 DELETE FROM partida_jokalariak WHERE id_partida=p_match AND id_jokalaria IN(SELECT value::integer FROM jsonb_array_elements_text(p_unplayed));
 DELETE FROM partidu_zigorrak WHERE id_partida=p_match;
 INSERT INTO partidu_zigorrak(id_partida,id_jokalaria,mota,minutua)
  SELECT p_match,id_jokalaria,mota,0 FROM jsonb_to_recordset(p_sanctions) s(id_jokalaria integer,mota text);
 RETURN jsonb_build_object('ok',true,'id',p_match);
END $$;
REVOKE ALL ON FUNCTION public.enforce_same_team_link(),public.validate_changed_team_parent(),public.save_team_match(integer,integer,integer,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_team_match(integer,integer,integer,jsonb,jsonb,jsonb,jsonb) TO service_role;
COMMIT;
