BEGIN;

-- NULL keeps older sessions and desktop clients compatible. Their duration can
-- still be derived from the drills until a coach explicitly saves a total.
ALTER TABLE public.saioak ADD COLUMN iraupena_minutuak integer
  CHECK (iraupena_minutuak BETWEEN 0 AND 999);

-- Extend the existing atomic writes, retaining their authorization, optimistic
-- concurrency checks and offline retry ledger. Abort if any expected SQL changes.
DO $migration$
DECLARE v_original text; v_updated text; v_needle text;
BEGIN
  v_original := pg_get_functiondef('public.save_team_session(integer,integer,integer,boolean,jsonb,jsonb,jsonb)'::regprocedure);
  v_needle := '  INSERT INTO public.saio_xehetasuna (id_saio, id_ariketa, ordena, iraupena_minutuak, taldea, aldaerak, paraleloa)';
  v_updated := replace(v_original, v_needle, $patch$
  UPDATE public.saioak SET iraupena_minutuak = CASE
    WHEN p_session->>'iraupena_minutuak' IS NOT NULL THEN (p_session->>'iraupena_minutuak')::integer
    ELSE v_source.iraupena_minutuak END
    WHERE id_saio = v_id AND id_taldea = p_team_id;
$patch$ || v_needle);
  IF v_updated = v_original THEN RAISE EXCEPTION 'Session duration patch did not match'; END IF;
  EXECUTE v_updated;

  v_original := pg_get_functiondef('public.commit_offline_operation(integer,integer,uuid,jsonb,jsonb)'::regprocedure);
  v_needle := '    INSERT INTO public.saio_xehetasuna(id_saio,id_ariketa,ordena,iraupena_minutuak,taldea,aldaerak,paraleloa)';
  v_updated := replace(v_original, v_needle, $patch$
    UPDATE public.saioak SET iraupena_minutuak = (v_session->>'iraupena_minutuak')::integer
      WHERE id_saio = v_id AND id_taldea = p_team_id;
$patch$ || v_needle);
  IF v_updated = v_original THEN RAISE EXCEPTION 'Offline duration patch did not match'; END IF;
  EXECUTE v_updated;

  v_original := pg_get_functiondef('public.session_template_action(integer,integer,text,jsonb,jsonb)'::regprocedure);
  v_needle := ' INSERT INTO saio_xehetasuna(id_saio,id_ariketa,ordena,iraupena_minutuak,taldea,aldaerak,paraleloa)';
  v_updated := replace(v_original, v_needle, $patch$
 UPDATE public.saioak SET iraupena_minutuak = COALESCE((v_session->>'iraupena_minutuak')::integer, v_template.total_minutes)
   WHERE id_saio = v_new_id AND id_taldea = p_team_id;
$patch$ || v_needle);
  IF v_updated = v_original THEN RAISE EXCEPTION 'Template duration patch did not match'; END IF;
  EXECUTE v_updated;
END $migration$;

COMMIT;
