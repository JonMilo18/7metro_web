BEGIN;

-- Keep the existing criteria checks, trigger, permissions and optimistic
-- concurrency controls. Only expand the allowed scores to half-star steps.
CREATE OR REPLACE FUNCTION public.valid_session_rating(p_criteria jsonb,p_scores jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE v_item jsonb; v_ids text[]='{}'; v_key text; v_value jsonb; v_score numeric;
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
  IF NOT v_key=ANY(v_ids) OR jsonb_typeof(v_value) IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  v_score=(v_value::text)::numeric;
  IF v_score<0.5 OR v_score>5 OR mod(v_score*2,1)<>0 THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
