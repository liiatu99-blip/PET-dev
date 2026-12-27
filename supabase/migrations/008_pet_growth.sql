-- 家庭基础信息不进入名片和托管投影。保存生日而不是会过期的年龄。
BEGIN;
ALTER TABLE public.pet_units
  ADD COLUMN birth_date date,
  ADD COLUMN estimated_birth boolean NOT NULL DEFAULT false,
  ADD COLUMN sex text CHECK (sex IN ('male','female')),
  ADD COLUMN neutered boolean,
  ADD COLUMN arrived_on date,
  ADD COLUMN group_size integer CHECK (group_size>0),
  ADD CONSTRAINT individual_info_only CHECK (unit_type='individual' OR
    (birth_date IS NULL AND sex IS NULL AND neutered IS NULL)),
  ADD CONSTRAINT group_count_only CHECK (unit_type='group' OR group_size IS NULL),
  ADD CONSTRAINT estimate_needs_date CHECK (NOT estimated_birth OR birth_date IS NOT NULL),
  ADD CONSTRAINT arrival_after_birth CHECK (estimated_birth OR arrived_on>=birth_date);
GRANT UPDATE(birth_date,estimated_birth,sex,neutered,arrived_on,group_size) ON public.pet_units TO authenticated;
-- 直接称重和用户明确标记的照护模板共用一份历史。不能仅凭旧模板名称猜测用途。
ALTER TABLE public.care_templates
  ADD COLUMN tracks_weight boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT template_weight_unit CHECK (NOT tracks_weight OR
    (field_type IS NOT DISTINCT FROM 'number' AND unit_label IS NOT NULL AND unit_label IN ('克','千克','公斤','kg','g')));
GRANT UPDATE(tracks_weight) ON public.care_templates TO authenticated;
ALTER TABLE public.care_logs ADD COLUMN measurement text CHECK (measurement='weight');
CREATE INDEX pet_recent_weight ON public.care_logs(pet_unit_id, created_at DESC)
  WHERE measurement='weight' AND voided_at IS NULL;
CREATE INDEX care_original_entry ON public.care_logs(superseded_by) WHERE superseded_by IS NOT NULL;

CREATE FUNCTION pet_private.pet_dates() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE today date:=(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
BEGIN
  IF NEW.birth_date>today OR NEW.arrived_on>today OR NEW.birth_date<date '0001-01-01' OR NEW.arrived_on<date '0001-01-01'
    THEN RAISE invalid_parameter_value; END IF;
  IF NOT NEW.estimated_birth AND NEW.birth_date IS NOT NULL AND TG_OP='UPDATE' AND
    EXISTS (SELECT FROM public.care_logs WHERE household_id=NEW.household_id AND pet_unit_id=NEW.id
      AND measurement='weight' AND voided_at IS NULL AND task_date<NEW.birth_date)
    THEN RAISE SQLSTATE 'PT400' USING MESSAGE='生日不能晚于已记录的称重日期，请先核对历史。'; END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pet_private.pet_dates() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER check_pet_dates BEFORE INSERT OR UPDATE OF birth_date,arrived_on,estimated_birth ON public.pet_units
  FOR EACH ROW EXECUTE FUNCTION pet_private.pet_dates();

CREATE FUNCTION pet_private.weight_template() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF NEW.tracks_weight AND NOT EXISTS (SELECT FROM public.pet_units WHERE household_id=NEW.household_id AND
      id=NEW.pet_unit_id AND unit_type='individual') THEN RAISE invalid_parameter_value; END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pet_private.weight_template() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER check_weight_template BEFORE INSERT OR UPDATE OF tracks_weight,pet_unit_id,household_id ON public.care_templates
  FOR EACH ROW EXECUTE FUNCTION pet_private.weight_template();

CREATE FUNCTION pet_private.validate_weight() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  original_kind text;
  birthday date;
BEGIN
  IF NEW.template_id IS NOT NULL THEN
    -- 更正沿用原记录的归类，不跟随后来的模板改动。
    SELECT measurement INTO original_kind FROM public.care_logs WHERE superseded_by=NEW.id;
    IF FOUND THEN
      NEW.measurement:=original_kind;
    ELSIF EXISTS (SELECT FROM public.care_templates WHERE id=NEW.template_id
        AND household_id=NEW.household_id AND pet_unit_id=NEW.pet_unit_id AND tracks_weight) THEN
      NEW.measurement:='weight';
    END IF;
  END IF;
  IF NEW.measurement='weight' THEN
    SELECT CASE WHEN NOT estimated_birth THEN birth_date END INTO birthday FROM public.pet_units
      WHERE id=NEW.pet_unit_id AND household_id=NEW.household_id AND unit_type='individual';
    IF NOT FOUND OR NEW.task_date<birthday OR NEW.record_type IS DISTINCT FROM 'number'
       OR NEW.unit_label IS NULL OR NEW.unit_label NOT IN ('克','千克','公斤','kg','g')
       OR NEW.value_number IS NULL OR NEW.value_number<=0 OR NEW.value_number>=1000000000
       OR NEW.value_number<>round(NEW.value_number,4) THEN
      RAISE SQLSTATE 'PT400' USING MESSAGE='体重须大于零，最多 4 位小数，称重日期不能早于生日。';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pet_private.validate_weight() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER check_weight_entry BEFORE INSERT ON public.care_logs
  FOR EACH ROW EXECUTE FUNCTION pet_private.validate_weight();

CREATE FUNCTION pet_private.save_weight(
  p_home uuid, p_pet uuid, p_request uuid, p_value numeric, p_unit text,
  p_at timestamptz, p_original uuid, p_undo boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  uid uuid:=auth.uid();
  actor text;
  pet record;
  prior public.care_logs;
  logged timestamptz;
  happened timestamptz;
  habitat uuid;
  habitat_label text;
  rid uuid:=gen_random_uuid();
BEGIN
  SELECT coalesce(m.display_name,CASE WHEN m.role='owner' THEN '户主' ELSE '家人' END)
    INTO actor FROM public.household_members m WHERE m.household_id=p_home AND m.user_id=uid FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  SELECT current_habitat_id,created_at INTO pet FROM public.pet_units
    WHERE id=p_pet AND household_id=p_home AND unit_type='individual' FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF p_request IS NULL OR p_undo IS NULL OR (p_undo AND p_original IS NULL) THEN RAISE invalid_parameter_value; END IF;

  logged:=clock_timestamp();
  SELECT * INTO prior FROM public.care_logs WHERE executor_user_id=uid AND request_id=p_request;
  IF FOUND THEN
    IF prior.pet_unit_id=p_pet AND prior.measurement='weight' AND prior.template_id IS NULL
      AND prior.voided_at IS NULL AND prior.value_number=p_value AND prior.unit_label=p_unit AND NOT p_undo
      AND (p_at IS NULL OR prior.created_at=p_at)
      AND (SELECT id FROM public.care_logs WHERE superseded_by=prior.id) IS NOT DISTINCT FROM p_original
      THEN RETURN prior.id; END IF;
    RAISE SQLSTATE 'PT409' USING MESSAGE='请刷新后核对这次称重。';
  END IF;

  IF p_original IS NOT NULL THEN
    SELECT * INTO prior FROM public.care_logs WHERE id=p_original AND pet_unit_id=p_pet
      AND household_id=p_home AND measurement='weight' AND template_id IS NULL AND executor_user_id=uid FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF prior.voided_at IS NOT NULL THEN
      IF p_undo AND prior.superseded_by IS NULL THEN RETURN prior.id; END IF;
      RAISE SQLSTATE 'PT409' USING MESSAGE='这条记录已变更，请刷新后核对。';
    END IF;
    UPDATE public.care_logs SET voided_at=logged, superseded_by=CASE WHEN NOT p_undo THEN rid END WHERE id=prior.id;
    IF p_undo THEN RETURN prior.id; END IF;
    happened:=prior.created_at;
    habitat:=prior.habitat_snapshot_id;
    habitat_label:=prior.habitat_name;
  ELSE
    happened:=coalesce(p_at,logged);
    IF NOT isfinite(happened) OR happened>logged OR happened<timestamptz '0001-01-01 00:00:00+08:00'
      THEN RAISE SQLSTATE 'PT400' USING MESSAGE='请核对实际称重时间。'; END IF;
    IF happened>=pet.created_at THEN
      SELECT from_habitat_id INTO habitat FROM public.unit_transfers
        WHERE pet_unit_id=p_pet AND transferred_at>happened ORDER BY transferred_at,id LIMIT 1;
      IF NOT FOUND THEN habitat:=pet.current_habitat_id; END IF;
      IF habitat IS NOT NULL THEN
        SELECT name INTO habitat_label FROM public.pet_units WHERE id=habitat AND household_id=p_home AND unit_type='habitat';
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
      END IF;
    END IF;
  END IF;
  INSERT INTO public.care_logs(id,household_id,pet_unit_id,task_date,value_number,unit_label,template_title,record_type,
    executor_user_id,executor_name,created_at,logged_at,habitat_snapshot_id,habitat_name,on_demand,request_id,measurement)
  VALUES(rid,p_home,p_pet,(happened AT TIME ZONE 'Asia/Shanghai')::date,p_value,p_unit,'体重','number',
    uid,actor,happened,logged,habitat,habitat_label,true,p_request,'weight');
  RETURN rid;
END
$$;

CREATE FUNCTION public.save_weight(
  p_home uuid, p_pet uuid, p_request uuid, p_value numeric, p_unit text,
  p_at timestamptz DEFAULT NULL, p_original uuid DEFAULT NULL, p_undo boolean DEFAULT false
) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT pet_private.save_weight(p_home,p_pet,p_request,p_value,p_unit,p_at,p_original,p_undo);
$$;
REVOKE ALL ON FUNCTION public.save_weight,pet_private.save_weight FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_weight,pet_private.save_weight TO authenticated;

-- 建档和第一笔称重同一事务，身份和初始环境仍由 001 的 RLS 校验。显式列清单忽略多余字段。
CREATE FUNCTION public.create_pet_profile(p_home uuid,p_profile jsonb,
  p_weight numeric DEFAULT NULL,p_weight_unit text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  pet uuid;
BEGIN
  INSERT INTO public.pet_units(household_id,unit_type,name,species,breed,avatar_url,current_habitat_id,public_bio,
    private_medical_notes,birth_date,estimated_birth,sex,neutered,arrived_on,group_size)
  VALUES(p_home,p_profile->>'unit_type',p_profile->>'name',p_profile->>'species',p_profile->>'breed',
    p_profile->>'avatar_url',(p_profile->>'current_habitat_id')::uuid,coalesce(p_profile->'public_bio','{}'::jsonb),
    p_profile->>'private_medical_notes',(p_profile->>'birth_date')::date,coalesce((p_profile->>'estimated_birth')::boolean,false),
    p_profile->>'sex',(p_profile->>'neutered')::boolean,(p_profile->>'arrived_on')::date,(p_profile->>'group_size')::integer)
  RETURNING id INTO pet;
  IF p_weight IS NOT NULL THEN
    PERFORM public.save_weight(p_home,pet,gen_random_uuid(),p_weight,p_weight_unit);
  END IF;
  RETURN pet;
END
$$;
REVOKE ALL ON FUNCTION public.create_pet_profile FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_pet_profile TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
