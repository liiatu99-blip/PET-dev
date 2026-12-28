-- 历史分页只返回事件标识，明细仍按家庭和档案走原表 RLS。
BEGIN;
DO $check$
BEGIN
  IF to_regprocedure('pet_private.is_family_invite(text)') IS NULL THEN
    RAISE EXCEPTION '请先完整执行 013_care_integrity.sql';
  END IF;
END
$check$;

CREATE INDEX pet_log_history_order ON public.care_logs (
  pet_unit_id, (coalesce(created_at, task_date::timestamp AT TIME ZONE 'Asia/Shanghai')) DESC,
  (coalesce(logged_at, '-infinity'::timestamptz)) DESC, id DESC
);
CREATE INDEX pet_transfer_history_order ON public.unit_transfers (
  pet_unit_id, (coalesce(transferred_at, '-infinity'::timestamptz)) DESC, id DESC
);
CREATE INDEX pet_numeric_history ON public.care_logs (pet_unit_id, task_date)
  WHERE voided_at IS NULL AND value_number IS NOT NULL;

-- 游标只有来源和行号。排序时刻从同一档案回查，保留 PostgreSQL 微秒精度。
-- 正反向各最多 30 项，额外 1 项只用于判断能否继续。迁移页也使用同一套排序。
CREATE FUNCTION public.pet_history_page(
  p_home uuid, p_pet uuid, p_cursor uuid DEFAULT NULL, p_kind text DEFAULT NULL,
  p_newer boolean DEFAULT false, p_moves_only boolean DEFAULT false
) RETURNS TABLE(kind text, entry_id uuid, corrected boolean)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE
  anchor_at timestamptz:='infinity';
  anchor_log timestamptz:='infinity';
BEGIN
  IF NOT pet_private.is_household_member(p_home) OR
    NOT EXISTS (SELECT FROM public.pet_units p WHERE p.id=p_pet AND p.household_id=p_home)
    THEN RAISE insufficient_privilege; END IF;
  IF p_newer IS NULL OR p_moves_only IS NULL OR
     (p_cursor IS NULL AND (p_newer OR p_kind IS NOT NULL)) OR
     (p_cursor IS NOT NULL AND (p_kind IS NULL OR p_kind NOT IN ('log','move') OR (p_moves_only AND p_kind<>'move')))
    THEN RAISE invalid_parameter_value; END IF;
  IF p_cursor IS NOT NULL THEN
    IF p_kind='log' THEN
      SELECT coalesce(l.created_at, l.task_date::timestamp AT TIME ZONE 'Asia/Shanghai'),
        coalesce(l.logged_at, '-infinity'::timestamptz) INTO anchor_at,anchor_log
        FROM public.care_logs l WHERE l.id=p_cursor AND l.household_id=p_home AND l.pet_unit_id=p_pet;
    ELSE
      SELECT coalesce(m.transferred_at, '-infinity'::timestamptz), coalesce(m.transferred_at, '-infinity'::timestamptz)
        INTO anchor_at,anchor_log FROM public.unit_transfers m WHERE m.id=p_cursor AND m.pet_unit_id=p_pet;
    END IF;
    IF NOT FOUND THEN RETURN; END IF;
  END IF;

  RETURN QUERY
  WITH events AS NOT MATERIALIZED (
    SELECT 'log'::text AS source, l.id,
      coalesce(l.created_at, l.task_date::timestamp AT TIME ZONE 'Asia/Shanghai') AS happened,
      coalesce(l.logged_at, '-infinity'::timestamptz) AS written
      FROM public.care_logs l WHERE NOT p_moves_only AND l.household_id=p_home AND l.pet_unit_id=p_pet
    UNION ALL
    SELECT 'move', m.id, coalesce(m.transferred_at, '-infinity'::timestamptz), coalesce(m.transferred_at, '-infinity'::timestamptz)
      FROM public.unit_transfers m WHERE m.pet_unit_id=p_pet
  ), page AS (
    (SELECT e.* FROM events e WHERE NOT p_newer AND
       (e.happened,e.written,e.id,e.source) < (anchor_at,anchor_log,p_cursor,p_kind)
       ORDER BY e.happened DESC,e.written DESC,e.id DESC,e.source DESC LIMIT 31)
    UNION ALL
    (SELECT e.* FROM events e WHERE p_newer AND
       (e.happened,e.written,e.id,e.source) > (anchor_at,anchor_log,p_cursor,p_kind)
       ORDER BY e.happened,e.written,e.id,e.source LIMIT 31)
  )
  SELECT p.source, p.id, p.source='log' AND EXISTS(
    SELECT FROM public.care_logs prior WHERE prior.superseded_by=p.id
      AND prior.household_id=p_home AND prior.pet_unit_id=p_pet
  )
  FROM page p ORDER BY p.happened DESC,p.written DESC,p.id DESC,p.source DESC;
END
$$;

-- 只投影绘图字段。按体重或模板和单位分组，长序列保留首尾和 29 段各自的极值。
-- 即使查看全部，每条曲线也最多传回 60 个真实数据点，原始记录仍能逐页查看。
CREATE FUNCTION public.pet_trend_points(p_home uuid, p_pet uuid, p_days integer DEFAULT 30)
RETURNS TABLE(
  id uuid, template_id uuid, task_date date, created_at timestamptz, logged_at timestamptz,
  measurement text, unit_label text, value_number numeric, on_demand boolean, record_type text,
  template_title text, series_count bigint
) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE
  today date:=(now() AT TIME ZONE 'Asia/Shanghai')::date;
BEGIN
  IF NOT pet_private.is_household_member(p_home) OR
    NOT EXISTS (SELECT FROM public.pet_units p WHERE p.id=p_pet AND p.household_id=p_home)
    THEN RAISE insufficient_privilege; END IF;
  IF p_days IS NULL OR p_days NOT IN (0,30,90) THEN RAISE invalid_parameter_value; END IF;
  RETURN QUERY
  WITH readings AS (
    SELECT l.id,l.template_id,l.task_date,l.created_at,l.logged_at,l.measurement,l.unit_label,l.value_number,
      l.on_demand,l.record_type,l.template_title,
      CASE WHEN l.measurement IS DISTINCT FROM 'weight' THEN l.template_id END AS metric,
      CASE WHEN l.measurement IS DISTINCT FROM 'weight'
        THEN coalesce(CASE WHEN l.record_type IS NULL THEN t.unit_label ELSE l.unit_label END,'') END AS unit_group,
      CASE WHEN l.measurement='weight' AND coalesce(l.unit_label,'') NOT IN ('克','g')
        THEN l.value_number*1000 ELSE l.value_number END AS magnitude
    FROM public.care_logs l
    LEFT JOIN public.care_templates t ON l.record_type IS NULL AND t.id=l.template_id AND t.household_id=p_home
    WHERE l.household_id=p_home AND l.pet_unit_id=p_pet AND l.voided_at IS NULL AND l.value_number IS NOT NULL
      AND (l.measurement='weight' OR l.template_id IS NOT NULL)
      AND l.task_date BETWEEN (CASE WHEN p_days=0 THEN '-infinity'::date ELSE today-(p_days-1) END) AND today
  ), ordered AS (
    SELECT r.*,row_number() OVER series AS position,count(*) OVER series AS total,
      ntile(29) OVER series AS segment
    FROM readings r
    WINDOW series AS (PARTITION BY r.metric,r.unit_group
      ORDER BY coalesce(r.created_at,r.task_date::timestamp AT TIME ZONE 'Asia/Shanghai'),r.logged_at NULLS FIRST,r.id DESC
      ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
  ), ranked AS (
    SELECT o.*,row_number() OVER (PARTITION BY o.metric,o.unit_group,o.segment ORDER BY o.magnitude,o.position) AS low,
      row_number() OVER (PARTITION BY o.metric,o.unit_group,o.segment ORDER BY o.magnitude DESC,o.position DESC) AS high
    FROM ordered o
  )
  SELECT s.id,s.template_id,s.task_date,s.created_at,s.logged_at,s.measurement,s.unit_label,s.value_number,
    s.on_demand,s.record_type,s.template_title,s.total
  FROM ranked s WHERE s.total<=60 OR s.position=1 OR s.position=s.total OR s.low=1 OR s.high=1
  ORDER BY s.metric NULLS FIRST,s.unit_group,s.position;
END
$$;

REVOKE ALL ON FUNCTION public.pet_history_page,public.pet_trend_points FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pet_history_page,public.pet_trend_points TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
