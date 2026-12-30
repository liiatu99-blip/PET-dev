-- 仅户主按需查看。整份交接使用同一条语句的快照，不保存第二套照护状态。
BEGIN;
DO $check$
BEGIN
  IF to_regclass('public.care_claims') IS NULL OR
     to_regprocedure('public.change_care_claim(uuid,uuid,uuid,date,text,uuid)') IS NULL THEN
    RAISE EXCEPTION '请先完整执行 016_care_claims.sql';
  END IF;
END
$check$;

CREATE FUNCTION public.handover_today(p_home uuid, p_grant uuid)
RETURNS TABLE (
  as_of timestamptz, pet_name text, caregiver_name text, expires_at timestamptz,
  claimed_at timestamptz, revoked_at timestamptz, changed text[],
  recent_title text, recent_at timestamptz, recent_extra boolean, recent_amount numeric, recent_unit text,
  plans jsonb
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE
  g record;
  moment timestamptz := statement_timestamp();
  today date := (moment AT TIME ZONE 'Asia/Shanghai')::date;
  shared boolean;
BEGIN
  IF NOT pet_private.is_household_member(p_home,true) THEN RAISE insufficient_privilege; END IF;
  SELECT h.pet_unit_id, h.pet_name, h.caregiver_name, h.created_at, h.expires_at, h.claimed_at, h.revoked_at,
    h.allowed_template_ids, h.template_titles, h.template_revisions INTO g
  FROM public.handover_grants h JOIN public.pet_units p ON p.id=h.pet_unit_id AND p.household_id=h.household_id
  WHERE h.id=p_grant AND h.household_id=p_home;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  -- 撤销较晚时不能延长原授权。恰在零点结束的托管当日没有交集。
  IF g.created_at IS NULL OR g.created_at>moment OR
     least(g.expires_at,g.revoked_at) <= (today::timestamp AT TIME ZONE 'Asia/Shanghai') THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='这份托管不在今天的交接范围内。';
  END IF;
  shared := EXISTS(SELECT FROM public.household_members m WHERE m.household_id=p_home AND m.user_id<>auth.uid());

  RETURN QUERY
  WITH scope AS (
    SELECT i, g.allowed_template_ids[i] AS task, g.template_titles[i] AS original,
      (t.is_active IS TRUE AND t.revision=g.template_revisions[i]) IS TRUE AS matches
    FROM generate_subscripts(g.allowed_template_ids,1) i
      LEFT JOIN public.care_templates t ON t.id=g.allowed_template_ids[i]
        AND t.household_id=p_home AND t.pet_unit_id=g.pet_unit_id
  ), recent AS (
    -- 最近一笔可以是随手记，只取这份托管当天的有效回执，不带观察正文。
    SELECT l.id, coalesce(l.template_title,s.original,'照护记录') AS title, l.created_at, l.on_demand,
      l.value_number, l.unit_label
    FROM public.care_logs l JOIN scope s ON s.task=l.template_id
    WHERE l.household_id=p_home AND l.pet_unit_id=g.pet_unit_id AND l.task_date=today
      AND l.handover_grant_id=p_grant AND l.voided_at IS NULL
    ORDER BY l.created_at DESC NULLS LAST,l.logged_at DESC NULLS LAST,l.id LIMIT 1
  ), daily AS (
    SELECT t.planned_time,t.created_at,t.id,jsonb_build_object(
      'title',coalesce(l.template_title,t.title), 'time',to_char(t.planned_time,'HH24:MI'),
      'scope',CASE WHEN s.task IS NULL THEN 'home' WHEN s.matches THEN 'shared' ELSE 'changed' END,
      'by',CASE WHEN l.id IS NULL THEN NULL WHEN l.handover_grant_id=p_grant THEN 'friend'
                WHEN l.handover_grant_id IS NULL THEN 'family' ELSE 'other' END,
      'at',l.created_at, 'amount',l.value_number, 'unit',l.unit_label,
      'latest',coalesce(l.id=(SELECT r.id FROM recent r),false),
      'until',c.expires_at, 'preparing',CASE WHEN c.expires_at>moment THEN
        CASE WHEN c.claimed_by=auth.uid() THEN '你' ELSE coalesce(m.display_name,'家人') END END
    ) AS item
    FROM public.care_templates t LEFT JOIN scope s ON s.task=t.id
      LEFT JOIN public.care_logs l ON l.household_id=p_home AND l.pet_unit_id=g.pet_unit_id
        AND l.template_id=t.id AND l.task_date=today AND NOT l.on_demand AND l.voided_at IS NULL
      LEFT JOIN public.care_claims c ON shared AND l.id IS NULL AND c.household_id=p_home
        AND c.template_id=t.id AND c.template_revision=t.revision AND c.task_date=today
      LEFT JOIN public.household_members m ON m.household_id=p_home AND m.user_id=c.claimed_by
    WHERE t.household_id=p_home AND t.pet_unit_id=g.pet_unit_id AND t.is_active
      AND (coalesce(t.schedule_cron,'daily')='daily' OR
           (t.schedule_cron='weekly' AND t.weekday=extract(isodow FROM today)))
  )
  SELECT moment, g.pet_name, g.caregiver_name, g.expires_at, g.claimed_at, g.revoked_at,
    ARRAY(SELECT s.original FROM scope s WHERE NOT s.matches ORDER BY s.i),
    r.title, r.created_at, r.on_demand, r.value_number, r.unit_label,
    coalesce((SELECT jsonb_agg(d.item ORDER BY d.planned_time NULLS LAST,d.created_at,d.id) FROM daily d),'[]'::jsonb)
  FROM (VALUES (1)) AS anchor(n) LEFT JOIN recent r ON true;
END
$$;
REVOKE ALL ON FUNCTION public.handover_today(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.handover_today(uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
