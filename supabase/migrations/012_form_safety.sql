-- 建档与创建任务的回执跟随成员关系删除，旧表单依靠版本号避免互相覆盖。
BEGIN;
ALTER TABLE public.pet_units ADD COLUMN revision uuid NOT NULL DEFAULT gen_random_uuid();
CREATE TRIGGER refresh_pet_revision BEFORE INSERT OR UPDATE ON public.pet_units
  FOR EACH ROW EXECUTE FUNCTION pet_private.refresh_care_revision();

-- 不保存照片、病历或完整表单。仅在未暴露的 schema 内由本人读写，不授予更新权限。
CREATE TABLE pet_private.form_receipts (
  household_id uuid NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  request_id uuid NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
  pet_unit_id uuid NOT NULL REFERENCES public.pet_units(id) ON DELETE CASCADE,
  PRIMARY KEY (household_id, user_id, request_id),
  FOREIGN KEY (household_id, user_id) REFERENCES public.household_members(household_id, user_id) ON DELETE CASCADE
);
CREATE INDEX form_receipts_pet_idx ON pet_private.form_receipts(pet_unit_id);
ALTER TABLE pet_private.form_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pet_private.form_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON pet_private.form_receipts TO authenticated;
CREATE POLICY form_receipts_read ON pet_private.form_receipts FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND pet_private.is_household_member(household_id));
CREATE POLICY form_receipts_insert ON pet_private.form_receipts FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND pet_private.is_household_member(household_id)
    AND pet_private.unit_belongs_to(pet_unit_id, household_id));

-- 复用 009 的家庭事务锁，让首次建档、普通建档、两位家人同时勾选模板都有确定顺序。
CREATE FUNCTION pet_private.previous_creation(p_home uuid, p_request uuid, p_fingerprint bytea)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  receipt pet_private.form_receipts%ROWTYPE;
BEGIN
  IF NOT pet_private.is_household_member(p_home) THEN RAISE insufficient_privilege; END IF;
  IF p_request IS NULL THEN RAISE invalid_parameter_value; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_home::text, 9));
  SELECT * INTO receipt FROM pet_private.form_receipts
    WHERE household_id = p_home AND user_id = auth.uid() AND request_id = p_request;
  IF FOUND AND receipt.fingerprint IS DISTINCT FROM p_fingerprint THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE = '上一次提交已保存，请返回档案核对后再编辑。';
  END IF;
  RETURN receipt.pet_unit_id;
END
$$;

CREATE FUNCTION public.create_pet_once(p_home uuid, p_request uuid, p_profile jsonb,
  p_weight numeric DEFAULT NULL, p_weight_unit text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  fingerprint bytea := sha256(convert_to(jsonb_build_array('profile', p_request, p_profile, p_weight, p_weight_unit)::text, 'UTF8'));
  pet uuid;
BEGIN
  pet := pet_private.previous_creation(p_home, p_request, fingerprint);
  IF pet IS NOT NULL THEN RETURN pet; END IF;
  pet := public.create_pet_profile(p_home, p_profile, p_weight, p_weight_unit);
  INSERT INTO pet_private.form_receipts(household_id, request_id, fingerprint, pet_unit_id)
    VALUES (p_home, p_request, fingerprint, pet);
  RETURN pet;
END
$$;

CREATE FUNCTION public.create_care_templates(p_home uuid, p_request uuid, p_pet uuid, p_tasks jsonb, p_presets boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  fingerprint bytea := sha256(convert_to(jsonb_build_array('templates', p_request, p_pet, p_tasks, p_presets)::text, 'UTF8'));
  item record;
BEGIN
  IF pet_private.previous_creation(p_home, p_request, fingerprint) IS NOT NULL THEN RETURN p_pet; END IF;
  IF NOT pet_private.unit_belongs_to(p_pet, p_home) THEN RAISE insufficient_privilege; END IF;
  IF p_presets IS NULL OR jsonb_typeof(p_tasks) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_tasks) NOT BETWEEN 1 AND (CASE WHEN p_presets THEN 12 ELSE 1 END)
  THEN RAISE invalid_parameter_value; END IF;
  FOR item IN SELECT * FROM jsonb_to_recordset(p_tasks) AS t(
    title text, field_type text, unit_label text, schedule_cron text, weekday smallint, planned_time text, tracks_weight boolean
  ) LOOP
    IF coalesce(char_length(btrim(item.title)), 0) NOT BETWEEN 1 AND 60 OR item.title ~ '[[:cntrl:]]'
      OR coalesce(item.field_type, '') NOT IN ('boolean', 'number', 'text')
      OR coalesce(item.schedule_cron, '') NOT IN ('daily', 'weekly', 'custom')
      OR (item.schedule_cron = 'weekly') IS DISTINCT FROM (item.weekday IS NOT NULL)
      OR (item.schedule_cron = 'custom' AND item.planned_time IS NOT NULL)
      OR item.planned_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      OR char_length(item.unit_label) > 16 OR (item.field_type <> 'number' AND item.unit_label IS NOT NULL)
    THEN RAISE invalid_parameter_value; END IF;
    -- 仅常用模板按标题跳过已添加项。手工创建的早晚两次同名任务仍然合法。
    IF p_presets AND EXISTS (SELECT FROM public.care_templates
        WHERE household_id = p_home AND pet_unit_id = p_pet AND title = btrim(item.title))
    THEN CONTINUE; END IF;
    INSERT INTO public.care_templates(household_id, pet_unit_id, title, field_type, unit_label,
      schedule_cron, weekday, planned_time, tracks_weight)
    VALUES (p_home, p_pet, btrim(item.title), item.field_type, item.unit_label, item.schedule_cron,
      item.weekday, item.planned_time::time, coalesce(item.tracks_weight, false));
  END LOOP;
  INSERT INTO pet_private.form_receipts(household_id, request_id, fingerprint, pet_unit_id)
    VALUES (p_home, p_request, fingerprint, p_pet);
  RETURN p_pet;
END
$$;

REVOKE ALL ON FUNCTION pet_private.previous_creation, public.create_pet_once, public.create_care_templates
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pet_private.previous_creation, public.create_pet_once, public.create_care_templates
  TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
