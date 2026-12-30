-- 临时接手只表示有人准备做。完成仍以有效计划记录为准。
BEGIN;
DO $preflight$
BEGIN
  IF to_regprocedure('public.change_supply(uuid,text,uuid,uuid,text,text,integer,integer)') IS NULL THEN
    RAISE EXCEPTION '请先执行截至 015 的迁移';
  END IF;
END
$preflight$;

CREATE TABLE public.care_claims (
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES public.care_templates(id) ON DELETE CASCADE,
  task_date date NOT NULL,
  template_revision uuid NOT NULL,
  claim_id uuid NOT NULL DEFAULT gen_random_uuid(),
  claimed_by uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (household_id,template_id,task_date),
  CONSTRAINT care_claims_member_fk FOREIGN KEY (household_id,claimed_by)
    REFERENCES public.household_members(household_id,user_id) ON DELETE CASCADE,
  CHECK (expires_at > (task_date::timestamp AT TIME ZONE 'Asia/Shanghai')
     AND expires_at <= ((task_date+1)::timestamp AT TIME ZONE 'Asia/Shanghai'))
);
ALTER TABLE public.care_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.care_claims FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.care_claims TO authenticated;
-- 当天已到时的行只用于提示先核对，不再占用任务。跨日不展示也不积累历史。
CREATE POLICY care_claims_read ON public.care_claims FOR SELECT TO authenticated USING (
  task_date=(statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date
  AND pet_private.is_household_member(household_id)
);

-- 家庭打卡、补记和托管都在持有模板共享锁时写入记录。与接手使用同一行串行化。
CREATE FUNCTION pet_private.clear_recorded_claim() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  DELETE FROM public.care_claims WHERE household_id=NEW.household_id
    AND template_id=NEW.template_id AND task_date=NEW.task_date;
  RETURN NEW;
END;
$$;
CREATE TRIGGER clear_recorded_claim AFTER INSERT ON public.care_logs
  FOR EACH ROW WHEN (NEW.template_id IS NOT NULL AND NOT NEW.on_demand AND NEW.voided_at IS NULL)
  EXECUTE FUNCTION pet_private.clear_recorded_claim();

CREATE FUNCTION pet_private.clear_changed_claim() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  DELETE FROM public.care_claims WHERE household_id=OLD.household_id AND template_id=OLD.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER clear_changed_claim AFTER UPDATE ON public.care_templates
  FOR EACH ROW WHEN (OLD.revision IS DISTINCT FROM NEW.revision)
  EXECUTE FUNCTION pet_private.clear_changed_claim();
REVOKE ALL ON FUNCTION pet_private.clear_recorded_claim(),pet_private.clear_changed_claim()
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION pet_private.care_claim_deadline(moment timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
  SELECT least(moment+interval '10 minutes',
    ((moment AT TIME ZONE 'Asia/Shanghai')::date+1)::timestamp AT TIME ZONE 'Asia/Shanghai');
$$;
REVOKE ALL ON FUNCTION pet_private.care_claim_deadline FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION pet_private.change_care_claim(p_home uuid,p_template uuid,p_revision uuid,p_day date,
  p_action text,p_previous uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid := auth.uid();
  task public.care_templates%ROWTYPE;
  prior public.care_claims%ROWTYPE;
  moment timestamptz;
  result uuid;
BEGIN
  PERFORM FROM public.household_members WHERE household_id=p_home AND user_id=actor FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF p_action IS NULL OR p_action NOT IN ('claim','release') OR p_day IS NULL OR p_revision IS NULL
     OR (p_action='release' AND p_previous IS NULL) THEN RAISE invalid_parameter_value; END IF;

  SELECT t.* INTO task FROM public.care_templates t WHERE t.id=p_template AND t.household_id=p_home
    AND EXISTS (SELECT FROM public.pet_units p WHERE p.id=t.pet_unit_id AND p.household_id=p_home)
    FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO prior FROM public.care_claims
    WHERE household_id=p_home AND template_id=p_template AND task_date=p_day FOR UPDATE;
  -- 等锁可能跨过截止点或零点，必须在锁内取当前时间。
  moment := clock_timestamp();
  IF p_day<>(moment AT TIME ZONE 'Asia/Shanghai')::date OR task.revision<>p_revision
    OR task.is_active IS NOT TRUE OR coalesce(task.schedule_cron,'daily') NOT IN ('daily','weekly')
    OR (task.schedule_cron='weekly' AND task.weekday IS DISTINCT FROM extract(isodow FROM p_day)) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='今天没有这项计划或安排已变更，请重新核对。';
  END IF;
  IF EXISTS (SELECT FROM public.care_logs WHERE template_id=p_template AND task_date=p_day
       AND NOT on_demand AND voided_at IS NULL) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='家里已经有人记过了，请查看完成记录。';
  END IF;

  IF p_action='release' THEN
    IF prior.claimed_by IS DISTINCT FROM actor OR prior.claim_id IS DISTINCT FROM p_previous
      OR prior.expires_at<=moment THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE='接手情况已变更，请先核对。';
    END IF;
    DELETE FROM public.care_claims WHERE household_id=p_home AND template_id=p_template AND task_date=p_day;
    RETURN prior.claim_id;
  END IF;
  IF NOT EXISTS (SELECT FROM public.household_members WHERE household_id=p_home AND user_id<>actor) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='家庭成员已变更，请重新核对。';
  END IF;
  IF prior.expires_at>moment THEN
    -- 同一人重试只回传原编号，不续期。
    IF prior.claimed_by=actor THEN RETURN prior.claim_id; END IF;
    RAISE SQLSTATE 'PT409' USING MESSAGE='家人已经接手了，请先和对方确认。';
  END IF;
  IF prior.claim_id IS DISTINCT FROM p_previous THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='接手情况已变更，请先核对是否已做。';
  END IF;
  -- 每个模板最多只留最近的一次。清掉过期行再生成新编号，旧交回按钮不能取消新接手。
  DELETE FROM public.care_claims WHERE household_id=p_home AND template_id=p_template;
  INSERT INTO public.care_claims(household_id,template_id,task_date,template_revision,claimed_by,expires_at)
    VALUES (p_home,p_template,p_day,p_revision,actor,pet_private.care_claim_deadline(moment))
    RETURNING claim_id INTO result;
  RETURN result;
END;
$$;
CREATE FUNCTION public.change_care_claim(p_home uuid,p_template uuid,p_revision uuid,p_day date,
  p_action text,p_previous uuid DEFAULT NULL)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT pet_private.change_care_claim(p_home,p_template,p_revision,p_day,p_action,p_previous);
$$;
REVOKE ALL ON FUNCTION pet_private.change_care_claim,public.change_care_claim FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION pet_private.change_care_claim,public.change_care_claim TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
