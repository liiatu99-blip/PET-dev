-- PET 里程碑三。保留已有档案和记录，不根据任务名称猜测旧周计划的星期。
BEGIN;

-- 约遛发布之前，新旧档案一律为家庭草稿。视图与底层函数共用同一检查。
CREATE OR REPLACE FUNCTION pet_private.read_pet_cards()
RETURNS TABLE (
  id uuid, household_id uuid, unit_type text, name text, species text, avatar_url text, public_bio jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.id, p.household_id, p.unit_type, p.name, p.species, p.avatar_url, p.public_bio
  FROM public.pet_units AS p
  JOIN public.household_members AS m ON m.household_id = p.household_id
  WHERE m.user_id = (SELECT auth.uid());
$$;

ALTER TABLE public.household_members ADD COLUMN display_name text
  CHECK (display_name IS NULL OR (char_length(display_name) BETWEEN 1 AND 16 AND display_name !~ '[[:cntrl:]]'));
ALTER TABLE public.care_templates
  ADD COLUMN weekday smallint CHECK (weekday BETWEEN 1 AND 7),
  ADD COLUMN planned_time time(0) CHECK (planned_time < time '24:00' AND extract(second FROM planned_time) = 0),
  ADD COLUMN revision uuid NOT NULL DEFAULT gen_random_uuid();
GRANT UPDATE (weekday, planned_time) ON public.care_templates TO authenticated;

CREATE FUNCTION pet_private.refresh_care_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  NEW.revision := gen_random_uuid();
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pet_private.refresh_care_revision() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER refresh_care_revision BEFORE INSERT OR UPDATE ON public.care_templates
  FOR EACH ROW EXECUTE FUNCTION pet_private.refresh_care_revision();

-- created_at 继续表示实际照护时刻。logged_at 表示写入时刻，旧记录没有此信息。
ALTER TABLE public.care_logs
  ADD COLUMN request_id uuid,
  ADD COLUMN logged_at timestamptz,
  ADD COLUMN on_demand boolean NOT NULL DEFAULT false,
  ADD COLUMN template_title text,
  ADD COLUMN record_type text CHECK (record_type IN ('boolean', 'number', 'text')),
  ADD COLUMN unit_label text,
  ADD COLUMN habitat_name text,
  ADD COLUMN voided_at timestamptz,
  ADD COLUMN superseded_by uuid,
  DROP CONSTRAINT care_logs_template_id_task_date_key;
-- 保留旧记录的每日唯一性。按需新记录和已撤销的版本不占用计划名额。
CREATE UNIQUE INDEX care_logs_scheduled_day ON public.care_logs(template_id, task_date)
  WHERE NOT on_demand AND voided_at IS NULL;
CREATE UNIQUE INDEX care_logs_request ON public.care_logs(executor_user_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX care_logs_family_day ON public.care_logs(household_id, task_date, created_at DESC)
  WHERE voided_at IS NULL;
CREATE INDEX care_templates_family_active ON public.care_templates(household_id, pet_unit_id)
  WHERE is_active;

-- 不能手填执行人、环境快照、迁移时间或覆盖旧值。只允许经校验的 RPC 和 002 的触发器写入。
REVOKE INSERT ON public.care_logs, public.unit_transfers FROM authenticated;
REVOKE DELETE ON public.pet_units, public.care_templates FROM authenticated;
ALTER FUNCTION pet_private.record_unit_transfer() SECURITY DEFINER;

-- 顺序为成员、对象、模板、原记录。与换缸共用对象锁，移除成员须等待正在提交的记录。
CREATE FUNCTION pet_private.save_care(
  p_home uuid, p_pet uuid, p_template uuid, p_revision uuid, p_day date,
  p_request uuid, p_value text, p_occurred timestamptz, p_original uuid, p_undo boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  actor text;
  pet public.pet_units;
  task public.care_templates;
  original public.care_logs;
  previous public.care_logs;
  row_id uuid := gen_random_uuid();
  written timestamptz;
  happened timestamptz;
  habitat uuid;
  habitat_label text;
  kind text;
  demand boolean;
  number_value numeric;
  note text := nullif(btrim(p_value, E' \t\r\n　'), '');
BEGIN
  SELECT coalesce(m.display_name, CASE WHEN m.role='owner' THEN '户主' ELSE '家人' END)
    INTO actor FROM public.household_members m
    WHERE m.household_id = p_home AND m.user_id = uid FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;

  SELECT * INTO pet FROM public.pet_units WHERE id=p_pet AND household_id=p_home FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO task FROM public.care_templates
    WHERE id=p_template AND household_id=p_home AND pet_unit_id=p_pet FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;

  IF p_request IS NULL OR p_day IS NULL OR p_undo IS NULL OR (p_undo AND p_original IS NULL) THEN
    RAISE invalid_parameter_value;
  END IF;
  written := clock_timestamp();
  -- 网络超时后重发，返回已提交的同一条；不把另一次观察吞掉。
  SELECT * INTO previous FROM public.care_logs
    WHERE executor_user_id=uid AND request_id=p_request;
  IF FOUND THEN
    IF previous.household_id=p_home AND previous.pet_unit_id=p_pet AND previous.template_id=p_template
      AND previous.task_date=p_day AND previous.voided_at IS NULL AND NOT p_undo
      AND ((p_occurred IS NULL AND (p_original IS NOT NULL OR previous.created_at=previous.logged_at))
        OR (p_occurred IS NOT NULL AND previous.created_at=p_occurred))
      AND (CASE WHEN previous.record_type='number' THEN
        CASE WHEN note ~ '^[+-]?[0-9]{1,9}([.][0-9]{1,4})?$' THEN previous.value_number=note::numeric
          ELSE false END
        ELSE previous.value_text IS NOT DISTINCT FROM note END)
      AND (SELECT l.id FROM public.care_logs l WHERE l.superseded_by=previous.id)
        IS NOT DISTINCT FROM p_original
    THEN RETURN previous.id; END IF;
    RAISE SQLSTATE 'PT409' USING MESSAGE = '这次提交已经处理过，请刷新后核对。';
  END IF;

  IF p_original IS NOT NULL THEN
    SELECT * INTO original FROM public.care_logs WHERE id=p_original AND household_id=p_home
      AND pet_unit_id=p_pet AND template_id=p_template AND executor_user_id=uid AND task_date=p_day
      AND request_id IS NOT NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF original.voided_at IS NOT NULL THEN
      IF p_undo AND original.superseded_by IS NULL THEN RETURN original.id; END IF;
      RAISE SQLSTATE 'PT409' USING MESSAGE = '原记录已经变更，请刷新后核对。';
    END IF;
    UPDATE public.care_logs SET voided_at=written, superseded_by=CASE WHEN NOT p_undo THEN row_id END
      WHERE id=original.id;
    IF p_undo THEN RETURN original.id; END IF;
    kind := original.record_type;
    demand := original.on_demand;
    happened := original.created_at;
    habitat := original.habitat_snapshot_id;
    habitat_label := original.habitat_name;
    task.title := original.template_title;
    task.unit_label := original.unit_label;
    IF kind='boolean' OR p_occurred IS NOT NULL THEN RAISE invalid_parameter_value; END IF;
  ELSE
    IF task.is_active IS NOT TRUE OR task.revision IS DISTINCT FROM p_revision THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = '照护安排已变更，请刷新后重试。';
    END IF;
    happened := coalesce(p_occurred, written);
    IF NOT isfinite(happened) OR happened > written OR p_day <> (happened AT TIME ZONE 'Asia/Shanghai')::date THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = '请核对北京时间，不能记在未来或跨天提交。';
    END IF;
    kind := coalesce(task.field_type,'boolean');
    demand := coalesce(task.schedule_cron,'daily')='custom';
    IF (task.schedule_cron='weekly' AND task.weekday IS DISTINCT FROM extract(isodow FROM p_day))
      OR coalesce(task.schedule_cron,'daily') NOT IN ('daily','weekly','custom') THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = '所选日期没有这项计划，请核对星期。';
    END IF;
    IF NOT demand AND EXISTS (
      SELECT FROM public.care_logs WHERE template_id=p_template AND task_date=p_day AND voided_at IS NULL
    ) THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = '家里已经有人记过了，请查看完成记录。';
    END IF;
    IF happened >= pet.created_at THEN
      SELECT u.from_habitat_id INTO habitat FROM public.unit_transfers u
        WHERE u.pet_unit_id=p_pet AND u.transferred_at > happened
        ORDER BY u.transferred_at, u.id LIMIT 1;
      IF NOT FOUND THEN habitat := pet.current_habitat_id; END IF;
      IF habitat IS NOT NULL THEN
        SELECT name INTO habitat_label FROM public.pet_units
          WHERE id=habitat AND household_id=p_home AND unit_type='habitat';
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
      END IF;
    END IF;
  END IF;

  IF kind='number' THEN
    IF note IS NULL OR note !~ '^[+-]?[0-9]{1,9}([.][0-9]{1,4})?$' THEN RAISE invalid_parameter_value; END IF;
    number_value := note::numeric;
    note := NULL;
  ELSIF (kind='text' AND (note IS NULL OR char_length(note)>500 OR note !~ '[^[:space:]　]'))
     OR (kind='boolean' AND note IS NOT NULL) THEN
    RAISE invalid_parameter_value;
  END IF;

  INSERT INTO public.care_logs(id, household_id, pet_unit_id, template_id, task_date, value_text,
    value_number, executor_user_id, executor_name, created_at, habitat_snapshot_id, habitat_name,
    request_id, on_demand, logged_at, template_title, record_type, unit_label)
  VALUES (row_id, p_home, p_pet, p_template, p_day, note, number_value, uid, actor, happened,
    habitat, habitat_label, p_request, demand, written, task.title, kind, task.unit_label);
  RETURN row_id;
END
$$;

CREATE FUNCTION public.save_care(
  p_home uuid, p_pet uuid, p_template uuid, p_revision uuid, p_day date,
  p_request uuid, p_value text DEFAULT NULL, p_occurred timestamptz DEFAULT NULL,
  p_original uuid DEFAULT NULL, p_undo boolean DEFAULT false
) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT pet_private.save_care(p_home,p_pet,p_template,p_revision,p_day,p_request,p_value,p_occurred,p_original,p_undo);
$$;
REVOKE ALL ON FUNCTION pet_private.save_care, public.save_care FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pet_private.save_care, public.save_care TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
