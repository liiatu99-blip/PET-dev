-- 一户一张补货单。每种规格只保留最近一次购买，补货不产生照护记录或订单。
BEGIN;
DO $preflight$
BEGIN
  IF to_regprocedure('public.pet_trend_points(uuid,uuid,integer)') IS NULL OR
     to_regprocedure('public.pet_history_page(uuid,uuid,uuid,text,boolean,boolean)') IS NULL THEN
    RAISE EXCEPTION '请先执行截至 014 的迁移';
  END IF;
END
$preflight$;

CREATE TABLE public.household_supplies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40 AND name !~ '[[:cntrl:]]'),
  spec text NOT NULL DEFAULT '' CHECK (char_length(spec)<=60 AND spec !~ '[[:cntrl:]]'),
  need_on date,
  claimed_by uuid,
  bought_on date,
  bought_by uuid,
  price_fen integer CHECK (price_fen BETWEEN 0 AND 9999999),
  remind_days integer CHECK (remind_days BETWEEN 1 AND 365),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (need_on IS NOT NULL OR bought_on IS NOT NULL),
  CHECK (claimed_by IS NULL OR need_on IS NOT NULL),
  CHECK (bought_on IS NOT NULL OR (bought_by IS NULL AND price_fen IS NULL)),
  -- 离家或注销后释放认领、去除账号关联，仍为家人保留上次的款式和价格。
  CONSTRAINT supplies_claim_fk FOREIGN KEY (household_id,claimed_by)
    REFERENCES public.household_members(household_id,user_id) ON DELETE SET NULL (claimed_by),
  CONSTRAINT supplies_buyer_fk FOREIGN KEY (household_id,bought_by)
    REFERENCES public.household_members(household_id,user_id) ON DELETE SET NULL (bought_by)
);
CREATE UNIQUE INDEX household_supplies_product ON public.household_supplies (
  household_id,lower(regexp_replace(normalize(name,NFKC),'[[:space:]]+','','g')),
  lower(regexp_replace(normalize(spec,NFKC),'[[:space:]]+','','g'))
);
CREATE INDEX household_supplies_due ON public.household_supplies(household_id,need_on);
CREATE TRIGGER refresh_supply_revision BEFORE INSERT OR UPDATE ON public.household_supplies
  FOR EACH ROW EXECUTE FUNCTION pet_private.refresh_care_revision();
ALTER TABLE public.household_supplies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.household_supplies FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.household_supplies TO authenticated;
CREATE POLICY supplies_read ON public.household_supplies FOR SELECT TO authenticated
  USING (pet_private.is_household_member(household_id));

-- 写入锁顺序为成员、用品。不能代他人认领，不能使用打开表单之后才刷新的版本。
CREATE FUNCTION pet_private.change_supply(p_home uuid,p_action text,p_id uuid,p_revision uuid,
  p_name text,p_spec text,p_price_fen integer,p_days integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid := auth.uid();
  today date := (statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  item public.household_supplies%ROWTYPE;
  title text := btrim(p_name,' 　');
  pack text := btrim(coalesce(p_spec,''),' 　');
  stocked boolean := p_action='stock';
  due boolean;
BEGIN
  PERFORM FROM public.household_members WHERE household_id=p_home AND user_id=actor FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION '请先核对当前家庭' USING ERRCODE='42501'; END IF;
  IF p_action IS NULL OR p_action NOT IN ('add','stock','edit','claim','release','buy','request','remind','remove')
    OR p_price_fen NOT BETWEEN 0 AND 9999999 OR p_days NOT BETWEEN 1 AND 365
    OR (p_action NOT IN ('stock','buy','edit') AND p_price_fen IS NOT NULL)
    OR (p_action NOT IN ('stock','buy','remind') AND p_days IS NOT NULL)
    OR (p_action NOT IN ('add','stock','edit') AND (p_name IS NOT NULL OR p_spec IS NOT NULL)) THEN
    RAISE EXCEPTION '请检查补货信息' USING ERRCODE='22023';
  END IF;
  IF p_action IN ('add','stock','edit') AND
     (title IS NULL OR normalize(title,NFKC) !~ '[^[:space:]]' OR char_length(title)>40
      OR char_length(pack)>60 OR title ~ '[[:cntrl:]]' OR pack ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION '请检查用品名称和规格' USING ERRCODE='22023';
  END IF;
  IF p_action IN ('add','stock') THEN
    IF p_id IS NOT NULL OR p_revision IS NOT NULL THEN RAISE EXCEPTION '请重新添加' USING ERRCODE='22023'; END IF;
    INSERT INTO public.household_supplies(household_id,name,spec,need_on,bought_on,bought_by,price_fen,remind_days)
      VALUES(p_home,title,pack,CASE WHEN stocked THEN today+p_days ELSE today END,
        CASE WHEN stocked THEN today END,CASE WHEN stocked THEN actor END,p_price_fen,p_days)
      RETURNING id INTO p_id;
    RETURN p_id;
  END IF;

  SELECT * INTO item FROM public.household_supplies WHERE household_id=p_home AND id=p_id FOR UPDATE;
  IF NOT FOUND OR item.revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION '补货单有变化，请核对最新状态' USING ERRCODE='PT409';
  END IF;
  IF item.claimed_by IS NOT NULL AND item.claimed_by<>actor THEN
    RAISE EXCEPTION '家人已经接手了，请先和对方确认' USING ERRCODE='PT409';
  END IF;
  due := coalesce(item.need_on<=today,false);
  IF p_action='claim' AND due AND item.claimed_by IS NULL THEN
    UPDATE public.household_supplies SET claimed_by=actor WHERE id=p_id;
  ELSIF p_action='release' AND item.claimed_by=actor THEN
    UPDATE public.household_supplies SET claimed_by=NULL WHERE id=p_id;
  ELSIF p_action='buy' AND due THEN
    UPDATE public.household_supplies SET claimed_by=NULL,bought_on=today,bought_by=actor,
      price_fen=p_price_fen,remind_days=p_days,need_on=today+p_days WHERE id=p_id;
  ELSIF p_action='request' AND NOT due THEN
    UPDATE public.household_supplies SET need_on=today WHERE id=p_id;
  ELSIF p_action='remind' AND item.claimed_by IS NULL AND (item.bought_on IS NOT NULL OR p_days IS NOT NULL) THEN
    UPDATE public.household_supplies SET need_on=today+p_days WHERE id=p_id;
  ELSIF p_action='edit' AND (item.bought_on IS NOT NULL OR p_price_fen IS NULL) THEN
    UPDATE public.household_supplies SET name=title,spec=pack,price_fen=p_price_fen WHERE id=p_id;
  ELSIF p_action='remove' THEN
    DELETE FROM public.household_supplies WHERE id=p_id;
  ELSE
    RAISE EXCEPTION '请核对用品的当前状态' USING ERRCODE='PT409';
  END IF;
  RETURN p_id;
END;
$$;
CREATE FUNCTION public.change_supply(p_home uuid,p_action text,p_id uuid DEFAULT NULL,p_revision uuid DEFAULT NULL,
  p_name text DEFAULT NULL,p_spec text DEFAULT NULL,p_price_fen integer DEFAULT NULL,p_days integer DEFAULT NULL)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT pet_private.change_supply(p_home,p_action,p_id,p_revision,p_name,p_spec,p_price_fen,p_days);
$$;
REVOKE ALL ON FUNCTION pet_private.change_supply,public.change_supply FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION pet_private.change_supply,public.change_supply TO authenticated;

-- 延续 010 的同一快照与角色范围。户主导出用品明细，不输出认领人或购买人的账号编号。
CREATE OR REPLACE FUNCTION public.export_pet_data()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  WITH me AS (
    SELECT m.household_id AS home, m.role, m.display_name, m.joined_at, h.name
    FROM public.household_members m JOIN public.households h ON h.id=m.household_id
    WHERE m.user_id=auth.uid()
  )
  SELECT jsonb_build_object(
    'household', (SELECT jsonb_build_object('name',name,'role',role,'display_name',display_name,'joined_at',joined_at) FROM me),
    'pets', ARRAY(SELECT to_jsonb(p) FROM (
      SELECT id,unit_type,name,species,breed,avatar_url,current_habitat_id,public_bio,private_medical_notes,
        birth_date,estimated_birth,sex,neutered,arrived_on,group_size,created_at
      FROM public.pet_units WHERE household_id=(SELECT home FROM me WHERE role='owner') ORDER BY created_at,id
    ) p),
    'templates', ARRAY(SELECT to_jsonb(t) FROM (
      SELECT id,pet_unit_id,title,field_type,unit_label,schedule_cron,weekday,planned_time,tracks_weight,is_active,created_at
      FROM public.care_templates WHERE household_id=(SELECT home FROM me WHERE role='owner') ORDER BY created_at,id
    ) t),
    'logs', ARRAY(SELECT to_jsonb(l) FROM (
      SELECT l.id,l.pet_unit_id, p.name AS pet_name,l.template_id,l.template_title,l.record_type,l.unit_label,
        l.task_date,l.value_number,l.value_text,l.executor_name,l.habitat_snapshot_id,l.habitat_name,
        l.created_at,l.logged_at,l.voided_at,l.superseded_by,l.measurement,l.on_demand,l.handover_grant_id
      FROM public.care_logs l LEFT JOIN public.pet_units p ON p.id=l.pet_unit_id AND p.household_id=l.household_id
      WHERE l.household_id=(SELECT home FROM me) AND ((SELECT role FROM me)='owner' OR l.executor_user_id=auth.uid())
      ORDER BY l.created_at,l.id
    ) l),
    'transfers', ARRAY(SELECT to_jsonb(t) FROM (
      SELECT t.id,t.pet_unit_id,t.from_habitat_id,t.to_habitat_id,t.note,t.transferred_at
      FROM public.unit_transfers t JOIN public.pet_units p ON p.id=t.pet_unit_id
      WHERE p.household_id=(SELECT home FROM me WHERE role='owner') ORDER BY t.transferred_at,t.id
    ) t),
    'supplies', ARRAY(SELECT to_jsonb(s) FROM (
      SELECT name,spec,need_on,bought_on,price_fen,remind_days,claimed_by IS NOT NULL AS claimed
      FROM public.household_supplies WHERE household_id=(SELECT home FROM me WHERE role='owner') ORDER BY created_at,id
    ) s),
    'handovers', ARRAY(SELECT to_jsonb(g) FROM (
      SELECT id,pet_unit_id,caregiver_name,allowed_template_ids,template_titles,instructions,
        created_at,claimed_at,expires_at,revoked_at
      FROM public.handover_grants WHERE household_id=(SELECT home FROM me WHERE role='owner') ORDER BY created_at,id
    ) g)
  );
$$;
NOTIFY pgrst,'reload schema';
COMMIT;
