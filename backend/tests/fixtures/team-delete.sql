-- Team owners can permanently delete a team and its team-scoped data.
BEGIN;

CREATE OR REPLACE FUNCTION public.delete_team_owned(p_team_id INTEGER, p_owner_id INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.team_memberships
    WHERE team_id = p_team_id AND user_id = p_owner_id AND role = 'owner'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.taldeak
    WHERE id_taldea = p_team_id AND id_erabiltzailea = p_owner_id
  ) THEN
    RAISE EXCEPTION 'Only the team creator can delete this team';
  END IF;

  DELETE FROM public.partida_plangintzak
    WHERE id_partida IN (SELECT id_partida FROM public.partidak WHERE id_taldea = p_team_id)
       OR id_plangintza IN (SELECT id_plangintza FROM public.plangintzak WHERE id_taldea = p_team_id);
  DELETE FROM public.saio_plangintzak
    WHERE id_saio IN (SELECT id_saio FROM public.saioak WHERE id_taldea = p_team_id)
       OR id_plangintza IN (SELECT id_plangintza FROM public.plangintzak WHERE id_taldea = p_team_id);

  DELETE FROM public.partidak WHERE id_taldea = p_team_id;
  DELETE FROM public.saioak WHERE id_taldea = p_team_id;
  DELETE FROM public.txapelketak WHERE id_taldea = p_team_id;
  DELETE FROM public.mikrozikloak WHERE id_taldea = p_team_id;
  DELETE FROM public.makrozikloak WHERE id_taldea = p_team_id;
  DELETE FROM public.plangintzak WHERE id_taldea = p_team_id;
  DELETE FROM public.progresioak WHERE id_taldea = p_team_id;
  DELETE FROM public.ariketak WHERE id_taldea = p_team_id;
  DELETE FROM public.jokalariak WHERE id_taldea = p_team_id;
  DELETE FROM public.taldeak WHERE id_taldea = p_team_id AND id_erabiltzailea = p_owner_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_team_owned(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_team_owned(INTEGER, INTEGER) TO service_role;

COMMIT;
