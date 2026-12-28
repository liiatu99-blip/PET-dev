-- 替换原有业务函数，沿用 001、005、007、011 的签名和最小执行权限。
-- 创建家庭不接受家庭邀请码。兼容旧客户端传入普通推广来源。
BEGIN;
DO $check$
BEGIN
  IF to_regclass('pet_private.form_receipts') IS NULL
     OR to_regprocedure('public.create_pet_once(uuid,uuid,jsonb,numeric,text)') IS NULL
     OR to_regprocedure('public.create_care_templates(uuid,uuid,uuid,jsonb,boolean)') IS NULL
     OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.pet_units'::regclass
       AND attname='revision' AND attnotnull AND NOT attisdropped)
  THEN RAISE EXCEPTION '请先完整执行 012_form_safety.sql'; END IF;
END
$check$;

CREATE FUNCTION pet_private.is_family_invite(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $$
  SELECT regexp_replace(value, '[[:space:]　-]', '', 'g') ~ '^[0-9a-fA-F]{24}$';
$$;
REVOKE ALL ON FUNCTION pet_private.is_family_invite FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION pet_private.create_first_household(p_name text, p_source_channel text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_household uuid;
  v_name text := btrim(p_name, E' \t\r\n　');
  v_channel text := coalesce(nullif(btrim(p_source_channel, E' \t\r\n　'), ''), 'direct');
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION '请先登录' USING ERRCODE = '42501';
  END IF;
  IF v_name IS NULL OR char_length(v_name) NOT BETWEEN 1 AND 50
     OR v_name ~ '[[:cntrl:]]' OR v_name !~ '[^[:space:]　]' THEN
    RAISE EXCEPTION '家庭名称应为 1 至 50 个字符' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_channel) > 64 OR v_channel ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION '渠道标识不能超过 64 个字符或包含控制字符' USING ERRCODE = '22023';
  END IF;
  IF pet_private.is_family_invite(v_name) OR pet_private.is_family_invite(v_channel) THEN
    RAISE EXCEPTION '请从「加入家庭」使用家庭邀请码。' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text, 0));
  SELECT m.household_id INTO v_household
  FROM public.household_members AS m
  WHERE m.user_id = v_user
  ORDER BY m.joined_at, m.household_id LIMIT 1;
  IF FOUND THEN
    RETURN v_household;
  END IF;
  INSERT INTO public.households (name, source_channel)
    VALUES (v_name, v_channel) RETURNING id INTO v_household;
  INSERT INTO public.household_members (household_id, user_id, role)
    VALUES (v_household, v_user, 'owner');
  RETURN v_household;
END;
$$;

-- 计划完成条件与 care_logs_scheduled_day 一致。改计划不改变已记下的按需属性。

CREATE OR REPLACE FUNCTION pet_private.save_care(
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
      SELECT FROM public.care_logs WHERE template_id=p_template AND task_date=p_day AND NOT on_demand AND voided_at IS NULL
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

CREATE OR REPLACE FUNCTION public.handover_session(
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
          WHERE template_id=p_task AND task_date=today AND NOT on_demand AND voided_at IS NULL) THEN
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
      SELECT max(coalesce(l.created_at,l.logged_at,l.task_date::timestamp AT TIME ZONE 'Asia/Shanghai')) AS done,
        count(*) FILTER (WHERE l.handover_grant_id=g.id) AS own
      FROM public.care_logs l WHERE l.template_id=c.id AND l.pet_unit_id=g.pet_unit_id
        AND l.household_id=g.household_id AND l.task_date=today AND l.voided_at IS NULL
        AND ((c.schedule_cron IS DISTINCT FROM 'custom' AND NOT l.on_demand)
          OR (c.schedule_cron='custom' AND l.on_demand AND l.handover_grant_id=g.id))
    ) s ON true
    WHERE c.id=ANY(g.allowed_template_ids) AND c.pet_unit_id=g.pet_unit_id AND c.household_id=g.household_id
      AND c.is_active IS TRUE AND c.revision=g.template_revisions[array_position(g.allowed_template_ids,c.id)];
  RETURN jsonb_build_object('id',g.id,'accepted',true,'caregiver',g.caregiver_name,
    'expires',g.expires_at,'pet',g.pet_name,'species',g.species,'unitType',g.unit_type,
    'instructions',g.instructions,'day',today,'tasks',tasks);
END
$$;

CREATE OR REPLACE FUNCTION public.claim_pet_reminders()
RETURNS TABLE(device uuid,endpoint text,p256dh text,auth_secret text,slot timestamp)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  local_now timestamp := now() AT TIME ZONE 'Asia/Shanghai';
BEGIN
  DELETE FROM pet_private.reminder_devices d WHERE NOT EXISTS (
    SELECT FROM auth.sessions s WHERE s.id=d.session_id AND s.user_id=d.user_id
      AND (s.not_after IS NULL OR s.not_after>now())
  );
  RETURN QUERY
    WITH due AS (
      SELECT d.id, pick.due_at
      FROM pet_private.reminder_devices d
      CROSS JOIN LATERAL (
        SELECT local_now::date + t.planned_time AS due_at FROM public.care_templates t
        WHERE t.household_id=d.household_id AND t.pet_unit_id IS NOT NULL AND t.is_active
          AND (coalesce(t.schedule_cron,'daily')='daily' OR
            (t.schedule_cron='weekly' AND t.weekday=extract(isodow FROM local_now)))
          AND local_now::date+t.planned_time>local_now-interval '5 minutes'
          AND local_now::date+t.planned_time<=local_now
          AND CASE WHEN d.quiet_start<d.quiet_end THEN t.planned_time<d.quiet_start OR t.planned_time>=d.quiet_end
            ELSE t.planned_time>=d.quiet_end AND t.planned_time<d.quiet_start END
          AND NOT EXISTS (SELECT FROM public.care_logs l WHERE l.template_id=t.id
            AND l.task_date=local_now::date AND NOT l.on_demand AND l.voided_at IS NULL)
        ORDER BY t.planned_time DESC LIMIT 1
      ) pick
      WHERE CASE WHEN d.quiet_start<d.quiet_end THEN local_now::time<d.quiet_start OR local_now::time>=d.quiet_end
              ELSE local_now::time>=d.quiet_end AND local_now::time<d.quiet_start END
        AND (d.last_slot IS NULL OR d.last_slot<pick.due_at OR
          (d.last_slot=pick.due_at AND d.attempts<3 AND d.next_try<=now()))
      ORDER BY d.id LIMIT 100 FOR UPDATE OF d SKIP LOCKED
    )
    UPDATE pet_private.reminder_devices d SET last_slot=due.due_at,
      attempts=CASE WHEN d.last_slot=due.due_at THEN d.attempts+1 ELSE 1 END,
      next_try=now()+interval '45 seconds'
    FROM due WHERE due.id=d.id
    RETURNING d.id,d.endpoint,d.p256dh,d.auth_secret,d.last_slot;
END
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
