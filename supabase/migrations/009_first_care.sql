-- 首次建档和首批安排必须一起生效。已建档家庭继续使用原有建档入口。
BEGIN;
CREATE FUNCTION public.start_first_pet(p_home uuid, p_kind text, p_species text, p_name text, p_tasks jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  pet uuid;
  item record;
BEGIN
  IF NOT pet_private.is_household_member(p_home) THEN RAISE insufficient_privilege; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('individual','group','habitat') OR
     coalesce(char_length(btrim(p_name)),0) NOT BETWEEN 1 AND 50 OR p_name ~ '[[:cntrl:]]' OR
     coalesce(char_length(btrim(p_species)),0) NOT BETWEEN 1 AND 40 OR p_species ~ '[[:cntrl:]]' OR
     jsonb_typeof(p_tasks) IS DISTINCT FROM 'array' OR jsonb_array_length(p_tasks)>6
  THEN RAISE invalid_parameter_value; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_home::text, 9));
  IF EXISTS (SELECT 1 FROM public.pet_units WHERE household_id=p_home) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='家里已经有档案了，请刷新照护清单。';
  END IF;
  pet := public.create_pet_profile(p_home, jsonb_build_object('unit_type',p_kind,'species',btrim(p_species),'name',btrim(p_name)));
  FOR item IN SELECT * FROM jsonb_to_recordset(p_tasks) AS t(
    title text,field_type text,unit_label text,schedule_cron text,weekday smallint,planned_time text,tracks_weight boolean
  ) LOOP
    IF coalesce(char_length(btrim(item.title)),0) NOT BETWEEN 1 AND 60 OR item.title ~ '[[:cntrl:]]' OR
       coalesce(item.field_type,'') NOT IN ('number','text','boolean') OR
       coalesce(item.schedule_cron,'') NOT IN ('daily','weekly','custom') OR
       (item.schedule_cron='weekly') IS DISTINCT FROM (item.weekday IS NOT NULL) OR
       (item.schedule_cron='custom' AND item.planned_time IS NOT NULL) OR
       item.planned_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR
       char_length(item.unit_label)>16 OR (item.field_type<>'number' AND item.unit_label IS NOT NULL)
    THEN RAISE invalid_parameter_value; END IF;
    INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,unit_label,schedule_cron,weekday,planned_time,tracks_weight)
      VALUES (p_home,pet,btrim(item.title),item.field_type,item.unit_label,item.schedule_cron,item.weekday,item.planned_time::time,
        coalesce(item.tracks_weight,false));
  END LOOP;
  RETURN pet;
END
$$;
REVOKE ALL ON FUNCTION public.start_first_pet FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.start_first_pet TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
