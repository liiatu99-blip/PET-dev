-- 一个链接只对应一个家庭中的一个对象。旧授权没有明确范围和版本，不能用作新链接。
BEGIN;
ALTER TABLE public.handover_grants
  ADD COLUMN pet_unit_id uuid REFERENCES public.pet_units(id) ON DELETE CASCADE,
  ADD COLUMN pet_name text,
  ADD COLUMN species text,
  ADD COLUMN unit_type text CHECK (unit_type IN ('individual','group','habitat')),
  ADD COLUMN instructions text CHECK (char_length(instructions)<=500),
  ADD COLUMN template_titles text[],
  ADD COLUMN template_revisions uuid[],
  ADD COLUMN claimed_at timestamptz,
  ADD COLUMN browser_digest text;
GRANT SELECT(pet_unit_id,pet_name,species,unit_type,instructions,template_titles,template_revisions,claimed_at)
  ON public.handover_grants TO authenticated;
CREATE INDEX grants_pet ON public.handover_grants(pet_unit_id);
CREATE UNIQUE INDEX grant_care_retry ON public.care_logs(handover_grant_id,request_id)
  WHERE handover_grant_id IS NOT NULL AND request_id IS NOT NULL;
COMMENT ON COLUMN public.handover_grants.token IS '007 起只保存随机链接令牌的 SHA-256 摘要，不授予前端 SELECT 权限';

-- 签发和撤销使用家庭用户的登录会话。逐项校验预览中选定的模板版本。
CREATE FUNCTION pet_private.issue_handover(
  p_home uuid, p_pet uuid, p_pet_name text, p_species text, p_caregiver text,
  p_until timestamptz, p_tasks uuid[], p_versions uuid[], p_instructions text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  item record;
  pet record;
  titles text[];
  secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  person text := btrim(p_caregiver,E' \t\r\n　');
BEGIN
  IF NOT pet_private.is_household_member(p_home,true) THEN RAISE insufficient_privilege; END IF;
  IF person IS NULL OR char_length(person) NOT BETWEEN 1 AND 24 OR person ~ '[[:cntrl:]]'
     OR person !~ '[^[:space:]　]' OR char_length(p_instructions)>500 OR p_until IS NULL OR NOT isfinite(p_until)
     OR coalesce(cardinality(p_tasks),0)=0 OR cardinality(p_versions) IS DISTINCT FROM cardinality(p_tasks)
     OR cardinality(p_tasks)<>(SELECT count(DISTINCT id) FROM unnest(p_tasks) AS u(id))
  THEN RAISE invalid_parameter_value; END IF;

  SELECT name,species,unit_type INTO pet FROM public.pet_units
    WHERE id=p_pet AND household_id=p_home FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF pet.name IS DISTINCT FROM p_pet_name OR pet.species IS DISTINCT FROM p_species THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='档案已更新，请刷新后重新确认。';
  END IF;
  FOR item IN
    SELECT t.id,t.revision,t.title,t.is_active,t.schedule_cron,t.weekday
    FROM public.care_templates t
    WHERE t.id=ANY(p_tasks) AND t.household_id=p_home AND t.pet_unit_id=p_pet
    ORDER BY t.id FOR SHARE
  LOOP
    IF item.is_active IS NOT TRUE OR item.revision IS DISTINCT FROM p_versions[array_position(p_tasks,item.id)]
      OR coalesce(item.schedule_cron,'daily') NOT IN ('daily','weekly','custom')
      OR (item.schedule_cron='weekly' AND item.weekday IS NULL)
    THEN RAISE SQLSTATE 'PT409' USING MESSAGE='任务已变化，请重新选择。'; END IF;
    titles[array_position(p_tasks,item.id)] := item.title;
  END LOOP;
  IF coalesce(cardinality(array_remove(titles,NULL)),0)<>cardinality(p_tasks) THEN RAISE insufficient_privilege; END IF;
  IF p_until<=clock_timestamp() THEN RAISE SQLSTATE 'PT400' USING MESSAGE='结束时间需要晚于当前时间。'; END IF;
  INSERT INTO public.handover_grants(
    household_id,pet_unit_id,pet_name,species,unit_type,caregiver_name,token,expires_at,
    allowed_template_ids,template_titles,template_revisions,instructions
  ) VALUES (
    p_home,p_pet,pet.name,pet.species,pet.unit_type,person,encode(sha256(convert_to(secret,'UTF8')),'hex'),
    p_until,p_tasks,titles,p_versions,nullif(btrim(p_instructions),'')
  );
  RETURN secret;
END
$$;

CREATE FUNCTION public.issue_handover(
  p_home uuid, p_pet uuid, p_pet_name text, p_species text, p_caregiver text,
  p_until timestamptz, p_tasks uuid[], p_versions uuid[], p_instructions text
) RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT pet_private.issue_handover(p_home,p_pet,p_pet_name,p_species,p_caregiver,p_until,p_tasks,p_versions,p_instructions);
$$;
CREATE FUNCTION pet_private.revoke_handover(p_home uuid, p_grant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT pet_private.is_household_member(p_home,true) THEN RAISE insufficient_privilege; END IF;
  UPDATE public.handover_grants SET revoked_at=coalesce(revoked_at,clock_timestamp())
    WHERE id=p_grant AND household_id=p_home;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END
$$;
CREATE FUNCTION public.revoke_handover(p_home uuid, p_grant uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT pet_private.revoke_handover(p_home,p_grant);
$$;
REVOKE ALL ON FUNCTION pet_private.issue_handover,public.issue_handover,pet_private.revoke_handover,
  public.revoke_handover FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION pet_private.issue_handover,public.issue_handover,pet_private.revoke_handover,
  public.revoke_handover TO authenticated;

-- 托管人不能改写既有记录。户主可从交接清单撤销误记，保留原始执行人与时间。
CREATE FUNCTION pet_private.void_handover_log(p_home uuid, p_grant uuid, p_log uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT pet_private.is_household_member(p_home,true) THEN RAISE insufficient_privilege; END IF;
  PERFORM 1 FROM public.handover_grants WHERE id=p_grant AND household_id=p_home
    AND pet_unit_id IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  UPDATE public.care_logs SET voided_at=coalesce(voided_at,clock_timestamp())
    WHERE id=p_log AND household_id=p_home AND handover_grant_id=p_grant AND executor_user_id IS NULL;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END
$$;
CREATE FUNCTION public.void_handover_log(p_home uuid, p_grant uuid, p_log uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT pet_private.void_handover_log(p_home,p_grant,p_log);
$$;
REVOKE ALL ON FUNCTION pet_private.void_handover_log,public.void_handover_log FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION pet_private.void_handover_log,public.void_handover_log TO authenticated;
CREATE INDEX logs_handover_household ON public.care_logs(household_id, created_at DESC)
  WHERE handover_grant_id IS NOT NULL;

-- 只允许 Next.js 服务端调用。锁顺序始终为授权、档案、模板。
-- 读、接收和提交使用同一入口，撤销与提交争用同一行。访问链接本身不消耗授权。
CREATE FUNCTION public.handover_session(
  p_digest text, p_browser text, p_action text,
  p_task uuid DEFAULT NULL, p_request uuid DEFAULT NULL, p_day date DEFAULT NULL, p_value text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  g public.handover_grants;
  t public.care_templates;
  previous public.care_logs;
  habitat uuid;
  habitat_label text;
  moment timestamptz;
  today date;
  kind text;
  demand boolean;
  number_value numeric;
  note text := nullif(btrim(p_value,E' \t\r\n　'),'');
  tasks jsonb;
BEGIN
  IF p_digest IS NULL OR p_browser IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_browser !~ '^[a-f0-9]{64}$'
     OR p_action IS NULL OR p_action NOT IN ('read','accept','record')
  THEN RAISE SQLSTATE 'PT410' USING MESSAGE='托管链接不可用。'; END IF;
  SELECT * INTO g FROM public.handover_grants WHERE token=p_digest FOR UPDATE;
  IF NOT FOUND OR g.revoked_at IS NOT NULL OR g.expires_at<=clock_timestamp() OR g.pet_unit_id IS NULL
     OR g.template_revisions IS NULL OR (g.browser_digest IS NOT NULL AND g.browser_digest<>p_browser)
  THEN RAISE SQLSTATE 'PT410' USING MESSAGE='托管链接不可用。'; END IF;
  IF g.browser_digest IS NULL THEN
    IF p_action='record' THEN RAISE insufficient_privilege; END IF;
    IF p_action='read' THEN
      RETURN jsonb_build_object('id',g.id,'accepted',false,'caregiver',g.caregiver_name,'expires',g.expires_at);
    END IF;
    UPDATE public.handover_grants SET browser_digest=p_browser,claimed_at=clock_timestamp() WHERE id=g.id;
  END IF;

  IF p_action='record' THEN
    IF p_task IS NULL OR NOT (p_task=ANY(g.allowed_template_ids)) OR p_request IS NULL OR p_day IS NULL
      THEN RAISE insufficient_privilege; END IF;
    SELECT current_habitat_id INTO habitat FROM public.pet_units
      WHERE id=g.pet_unit_id AND household_id=g.household_id FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT * INTO t FROM public.care_templates
      WHERE id=p_task AND household_id=g.household_id AND pet_unit_id=g.pet_unit_id FOR SHARE;
    IF NOT FOUND OR t.is_active IS NOT TRUE OR t.revision IS DISTINCT FROM
        g.template_revisions[array_position(g.allowed_template_ids,p_task)]
      THEN RAISE SQLSTATE 'PT409' USING MESSAGE='这项任务已调整，请联系主人。'; END IF;
  END IF;

  -- 等待档案或模板锁跨过截止时刻时，不能使用事务开始的时间判断。
  moment := clock_timestamp();
  today := (moment AT TIME ZONE 'Asia/Shanghai')::date;
  IF moment>=g.expires_at THEN RAISE SQLSTATE 'PT410' USING MESSAGE='托管链接不可用。'; END IF;

  IF p_action='record' THEN
    IF today<>p_day OR (t.schedule_cron='weekly' AND t.weekday IS DISTINCT FROM extract(isodow FROM today)) THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE='今天的安排有变化，请重新查看。';
    END IF;
    kind:=coalesce(t.field_type,'boolean');
    demand:=coalesce(t.schedule_cron,'daily')='custom';
    IF kind='number' THEN
      IF note IS NULL OR note !~ '^[+-]?[0-9]{1,9}([.][0-9]{1,4})?$' THEN RAISE invalid_parameter_value; END IF;
      number_value:=note::numeric;
      note:=NULL;
    ELSIF (kind='text' AND (note IS NULL OR char_length(note)>500 OR note !~ '[^[:space:]　]'))
      OR (kind='boolean' AND note IS NOT NULL) THEN RAISE invalid_parameter_value;
    END IF;
    SELECT * INTO previous FROM public.care_logs WHERE handover_grant_id=g.id AND request_id=p_request;
    IF FOUND THEN
      IF previous.voided_at IS NOT NULL THEN
        RAISE SQLSTATE 'PT409' USING MESSAGE='这条记录已由主人撤销，请核对后重新记录。';
      END IF;
      IF previous.template_id IS DISTINCT FROM p_task OR previous.task_date<>today
        OR previous.value_text IS DISTINCT FROM note OR previous.value_number IS DISTINCT FROM number_value
      THEN RAISE SQLSTATE 'PT409' USING MESSAGE='这次提交已处理，请核对记录。'; END IF;
    ELSE
      IF NOT demand AND EXISTS(SELECT FROM public.care_logs
          WHERE template_id=p_task AND task_date=today AND voided_at IS NULL) THEN
        RAISE SQLSTATE 'PT409' USING MESSAGE='今天已经记过了，无需重复照护。';
      END IF;
      IF habitat IS NOT NULL THEN
        SELECT name INTO habitat_label FROM public.pet_units WHERE id=habitat AND household_id=g.household_id
          AND unit_type='habitat';
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
      END IF;
      INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,task_date,value_text,value_number,
        handover_grant_id,executor_name,created_at,logged_at,habitat_snapshot_id,habitat_name,request_id,
        on_demand,template_title,record_type,unit_label)
      VALUES (g.household_id,g.pet_unit_id,p_task,today,note,number_value,g.id,g.caregiver_name,moment,moment,
        habitat,habitat_label,p_request,demand,t.title,kind,t.unit_label);
    END IF;
  END IF;

  -- 只给被托管人当天的执行状态。绝不下发家庭成员身份、照护值、照片、自由病历或档案整行。
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'title',c.title,'type',coalesce(c.field_type,'boolean'),'unit',c.unit_label,
      'cycle',coalesce(c.schedule_cron,'daily'),'weekday',c.weekday,'time',c.planned_time,
      'done',s.done,'own',s.own
    ) ORDER BY array_position(g.allowed_template_ids,c.id)), '[]'::jsonb)
    INTO tasks FROM public.care_templates c
    LEFT JOIN LATERAL (
      SELECT max(l.created_at) AS done,count(*) FILTER (WHERE l.handover_grant_id=g.id) AS own
      FROM public.care_logs l WHERE l.template_id=c.id AND l.pet_unit_id=g.pet_unit_id
        AND l.household_id=g.household_id AND l.task_date=today AND l.voided_at IS NULL
        AND (c.schedule_cron IS DISTINCT FROM 'custom' OR l.handover_grant_id=g.id)
    ) s ON true
    WHERE c.id=ANY(g.allowed_template_ids) AND c.pet_unit_id=g.pet_unit_id AND c.household_id=g.household_id
      AND c.is_active IS TRUE AND c.revision=g.template_revisions[array_position(g.allowed_template_ids,c.id)];
  RETURN jsonb_build_object('id',g.id,'accepted',true,'caregiver',g.caregiver_name,
    'expires',g.expires_at,'pet',g.pet_name,'species',g.species,'unitType',g.unit_type,
    'instructions',g.instructions,'day',today,'tasks',tasks);
END
$$;
REVOKE ALL ON FUNCTION public.handover_session FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.handover_session TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
