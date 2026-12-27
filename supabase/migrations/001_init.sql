-- 在 Supabase 的数据库所有者上下文中执行，一次迁移一笔事务。
BEGIN;
SET LOCAL search_path = public, pg_catalog;

-- 1. 家庭表（以家庭为单位去重，挂接渠道邀请码）
CREATE TABLE households (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  source_channel TEXT DEFAULT 'direct',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. 家庭成员表
CREATE TABLE household_members (
  household_id UUID REFERENCES households(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT CHECK (role IN ('owner', 'member')) DEFAULT 'member',
  joined_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (household_id, user_id)
);

-- 3. 全品类对象表（个体 / 群体 / 环境）
CREATE TABLE pet_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE,
  unit_type TEXT CHECK (unit_type IN ('individual', 'group', 'habitat')) NOT NULL,
  name TEXT NOT NULL,
  species TEXT NOT NULL,
  avatar_url TEXT,
  current_habitat_id UUID REFERENCES pet_units(id),
  public_bio JSONB DEFAULT '{}'::jsonb,
  private_medical_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. 环境迁移记录表（保证换缸后历史可追溯）
CREATE TABLE unit_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_unit_id UUID REFERENCES pet_units(id) ON DELETE CASCADE,
  from_habitat_id UUID REFERENCES pet_units(id),
  to_habitat_id UUID REFERENCES pet_units(id),
  note TEXT,
  transferred_at TIMESTAMPTZ DEFAULT now()
);

-- 5. 自定义照护任务模板
CREATE TABLE care_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE,
  pet_unit_id UUID REFERENCES pet_units(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  field_type TEXT CHECK (field_type IN ('boolean', 'number', 'text')) DEFAULT 'boolean',
  unit_label TEXT,
  schedule_cron TEXT DEFAULT 'daily',
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 6. 限时托管授权表
CREATE TABLE handover_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  caregiver_name TEXT NOT NULL,
  allowed_template_ids UUID[] NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. 照护执行记录表（核心：唯一约束防重复计数）
CREATE TABLE care_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE,
  pet_unit_id UUID REFERENCES pet_units(id) ON DELETE CASCADE,
  habitat_snapshot_id UUID REFERENCES pet_units(id),
  template_id UUID REFERENCES care_templates(id) ON DELETE SET NULL,
  task_date DATE NOT NULL DEFAULT CURRENT_DATE,
  value_text TEXT,
  value_number NUMERIC,
  executor_user_id UUID,
  executor_name TEXT NOT NULL,
  handover_grant_id UUID REFERENCES handover_grants(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (template_id, task_date)
);

-- 8. 约遛活动与邀约表
CREATE TABLE walk_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_household_id UUID REFERENCES households(id) ON DELETE CASCADE,
  host_pet_id UUID REFERENCES pet_units(id) ON DELETE CASCADE,
  zone_name TEXT NOT NULL,
  time_slot TIMESTAMPTZ NOT NULL,
  play_style TEXT,
  visibility_mode TEXT CHECK (visibility_mode IN ('public', 'fuzzy', 'friends', 'stealth')) DEFAULT 'fuzzy',
  is_team_organized BOOLEAN DEFAULT false,
  status TEXT CHECK (status IN ('open', 'matched', 'completed', 'cancelled')) DEFAULT 'open',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. 约遛响应与同行核销表
CREATE TABLE walk_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  walk_event_id UUID REFERENCES walk_events(id) ON DELETE CASCADE,
  guest_household_id UUID REFERENCES households(id) ON DELETE CASCADE,
  guest_pet_id UUID REFERENCES pet_units(id) ON DELETE CASCADE,
  status TEXT CHECK (status IN ('invited', 'accepted', 'declined', 'attended')) DEFAULT 'invited',
  responded_at TIMESTAMPTZ,
  checked_in_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (walk_event_id, guest_household_id)
);

-- 10. 宠物好友关系表
CREATE TABLE pet_friendships (
  pet_a_id UUID REFERENCES pet_units(id) ON DELETE CASCADE,
  pet_b_id UUID REFERENCES pet_units(id) ON DELETE CASCADE,
  first_met_walk_id UUID REFERENCES walk_events(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (pet_a_id, pet_b_id)
);

-- 主键与 UNIQUE 已覆盖 (household_id, user_id)、(template_id, task_date)、
-- (walk_event_id, guest_household_id) 和 (pet_a_id, pet_b_id)。
CREATE INDEX household_members_user_joined_idx ON household_members (user_id, joined_at, household_id);
CREATE INDEX households_source_idx ON households (source_channel, created_at);
CREATE INDEX pet_units_household_idx ON pet_units (household_id, created_at);
CREATE INDEX pet_units_habitat_idx ON pet_units (current_habitat_id);
CREATE INDEX transfers_pet_time_idx ON unit_transfers (pet_unit_id, transferred_at DESC);
CREATE INDEX transfers_from_idx ON unit_transfers (from_habitat_id);
CREATE INDEX transfers_to_idx ON unit_transfers (to_habitat_id);
CREATE INDEX care_templates_household_idx ON care_templates (household_id, is_active);
CREATE INDEX care_templates_pet_idx ON care_templates (pet_unit_id);
CREATE INDEX grants_household_expiry_idx ON handover_grants (household_id, expires_at);
CREATE INDEX care_logs_household_date_idx ON care_logs (household_id, task_date DESC);
CREATE INDEX care_logs_pet_date_idx ON care_logs (pet_unit_id, task_date DESC);
CREATE INDEX care_logs_habitat_idx ON care_logs (habitat_snapshot_id);
CREATE INDEX care_logs_grant_idx ON care_logs (handover_grant_id);
CREATE INDEX walk_events_household_idx ON walk_events (host_household_id, time_slot);
CREATE INDEX walk_events_zone_status_idx ON walk_events (zone_name, status, time_slot);
CREATE INDEX walk_events_pet_idx ON walk_events (host_pet_id);
CREATE INDEX participants_guest_idx ON walk_participants (guest_household_id, status);
CREATE INDEX participants_pet_idx ON walk_participants (guest_pet_id);
CREATE INDEX friendships_pet_b_idx ON pet_friendships (pet_b_id);
CREATE INDEX friendships_walk_idx ON pet_friendships (first_met_walk_id);

ALTER TABLE households ENABLE ROW LEVEL SECURITY;
ALTER TABLE household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE pet_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE care_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE handover_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE care_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE walk_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE walk_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE pet_friendships ENABLE ROW LEVEL SECURITY;

-- 收回 Supabase 项目可能预先授予的新表权限。下方只开放明确的操作和列。
REVOKE ALL ON households, household_members, pet_units, unit_transfers,
  care_templates, handover_grants, care_logs, walk_events, walk_participants,
  pet_friendships FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON households, household_members, pet_units,
  unit_transfers, care_templates, handover_grants, care_logs, walk_events,
  walk_participants, pet_friendships TO service_role;

-- 此 schema 不加入 Supabase 暴露的 API schema。函数只使用固定、全限定的对象名。
CREATE SCHEMA IF NOT EXISTS pet_private;
REVOKE ALL ON SCHEMA pet_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA pet_private TO authenticated;

-- 由表所有者查询成员表，避免成员表的 RLS 再次触发自身。
-- 用户身份只从已校验的会话读取，不接受调用者提供的 user_id。
CREATE FUNCTION pet_private.is_household_member(p_household_id uuid, p_owner_only boolean DEFAULT false)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_members AS m
    WHERE m.household_id = p_household_id AND m.user_id = (SELECT auth.uid())
      AND (NOT p_owner_only OR m.role = 'owner')
  );
$$;
REVOKE ALL ON FUNCTION pet_private.is_household_member(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pet_private.is_household_member(uuid, boolean) TO authenticated;

-- 建家是一个原子操作。按用户序列化并发请求，第二次提交只返回已有家庭。
CREATE FUNCTION pet_private.create_first_household(p_name text, p_source_channel text)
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
    RAISE EXCEPTION '渠道邀请码不能超过 64 个字符或包含控制字符' USING ERRCODE = '22023';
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
REVOKE ALL ON FUNCTION pet_private.create_first_household(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pet_private.create_first_household(text, text) TO authenticated;

CREATE FUNCTION public.create_household(p_name text, p_source_channel text DEFAULT 'direct')
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT pet_private.create_first_household(p_name, p_source_channel);
$$;
REVOKE ALL ON FUNCTION public.create_household(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_household(text, text) TO authenticated;

GRANT SELECT ON households, household_members TO authenticated;
GRANT UPDATE (name) ON households TO authenticated;
CREATE POLICY households_read ON households FOR SELECT TO authenticated
  USING (pet_private.is_household_member(id));
CREATE POLICY households_rename ON households FOR UPDATE TO authenticated
  USING (pet_private.is_household_member(id, true))
  WITH CHECK (pet_private.is_household_member(id, true));
CREATE POLICY household_members_read ON household_members FOR SELECT TO authenticated
  USING (pet_private.is_household_member(household_id));
-- 不允许客户端直接新建家庭、添加成员、修改角色或转移归属。

-- 通过调用者本人的 RLS 校验相关对象，防止把其他家庭的公开 ID 当作本家庭外键。
CREATE FUNCTION pet_private.unit_belongs_to(p_unit uuid, p_household uuid, p_habitat boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.pet_units AS u
    WHERE u.id = p_unit AND u.household_id = p_household
      AND (NOT p_habitat OR u.unit_type = 'habitat')
  );
$$;
REVOKE ALL ON FUNCTION pet_private.unit_belongs_to(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pet_private.unit_belongs_to(uuid, uuid, boolean) TO authenticated;

GRANT SELECT, INSERT, DELETE ON pet_units TO authenticated;
GRANT UPDATE (name, species, avatar_url, current_habitat_id, public_bio, private_medical_notes)
  ON pet_units TO authenticated;
CREATE POLICY pet_units_family ON pet_units FOR ALL TO authenticated
  USING (pet_private.is_household_member(household_id))
  WITH CHECK (
    pet_private.is_household_member(household_id)
    AND (current_habitat_id IS NULL OR (current_habitat_id <> id
      AND pet_private.unit_belongs_to(current_habitat_id, household_id, true)))
  );

GRANT SELECT, INSERT ON unit_transfers TO authenticated;
CREATE POLICY transfers_read ON unit_transfers FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.pet_units AS u
    WHERE u.id = pet_unit_id AND pet_private.is_household_member(u.household_id)
  ));
CREATE POLICY transfers_record ON unit_transfers FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.pet_units AS u
    WHERE u.id = pet_unit_id AND pet_private.is_household_member(u.household_id)
      AND (from_habitat_id IS NULL OR pet_private.unit_belongs_to(from_habitat_id, u.household_id, true))
      AND (to_habitat_id IS NULL OR pet_private.unit_belongs_to(to_habitat_id, u.household_id, true))
  ));

GRANT SELECT, INSERT, DELETE ON care_templates TO authenticated;
GRANT UPDATE (title, field_type, unit_label, schedule_cron, is_active) ON care_templates TO authenticated;
CREATE POLICY templates_family ON care_templates FOR ALL TO authenticated
  USING (pet_private.is_household_member(household_id))
  WITH CHECK (
    pet_private.is_household_member(household_id)
    AND (pet_unit_id IS NULL OR pet_private.unit_belongs_to(pet_unit_id, household_id))
  );

-- 托管授权只允许户主读元信息。token 与授权写操作仅留给后续服务端流程。
GRANT SELECT (id, household_id, caregiver_name, allowed_template_ids, expires_at, revoked_at, created_at)
  ON handover_grants TO authenticated;
CREATE POLICY grants_owner_read ON handover_grants FOR SELECT TO authenticated
  USING (pet_private.is_household_member(household_id, true));

GRANT SELECT, INSERT ON care_logs TO authenticated;
CREATE POLICY logs_read ON care_logs FOR SELECT TO authenticated
  USING (pet_private.is_household_member(household_id));
CREATE POLICY logs_record ON care_logs FOR INSERT TO authenticated
  WITH CHECK (
    pet_private.is_household_member(household_id)
    AND executor_user_id = (SELECT auth.uid()) AND handover_grant_id IS NULL
    AND (pet_unit_id IS NULL OR pet_private.unit_belongs_to(pet_unit_id, household_id))
    AND (habitat_snapshot_id IS NULL OR pet_private.unit_belongs_to(habitat_snapshot_id, household_id, true))
    AND (template_id IS NULL OR EXISTS (
      SELECT 1 FROM public.care_templates AS t
      WHERE t.id = care_logs.template_id AND t.household_id = care_logs.household_id
        AND (t.pet_unit_id IS NULL OR t.pet_unit_id = care_logs.pet_unit_id)
    ))
  );

-- 原始约遛记录归主办家庭。跨家庭关系由后续受控流程建立，客户端不能代他人确认。
GRANT SELECT, DELETE ON walk_events TO authenticated;
GRANT INSERT (host_household_id, host_pet_id, zone_name, time_slot, play_style, visibility_mode)
  ON walk_events TO authenticated;
GRANT UPDATE (zone_name, time_slot, play_style, visibility_mode, status) ON walk_events TO authenticated;
CREATE POLICY events_host ON walk_events FOR ALL TO authenticated
  USING (pet_private.is_household_member(host_household_id))
  WITH CHECK (
    pet_private.is_household_member(host_household_id)
    AND pet_private.unit_belongs_to(host_pet_id, host_household_id)
  );

GRANT SELECT ON walk_participants, pet_friendships TO authenticated;
CREATE POLICY participants_parties ON walk_participants FOR SELECT TO authenticated
  USING (
    pet_private.is_household_member(guest_household_id)
    OR EXISTS (
      SELECT 1 FROM public.walk_events AS e
      WHERE e.id = walk_event_id AND pet_private.is_household_member(e.host_household_id)
    )
  );
CREATE POLICY friendships_parties ON pet_friendships FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.pet_units AS u
    WHERE u.id IN (pet_a_id, pet_b_id) AND pet_private.is_household_member(u.household_id)
  ));

-- 唯一允许跨家庭公开的投影。函数返回值是七列白名单，不返回 pet_units 整行。
-- 视图按调用者权限执行；只有这个无参数、只读函数可跨过底表的成员策略。
CREATE FUNCTION pet_private.read_pet_cards()
RETURNS TABLE (
  id uuid, household_id uuid, unit_type text, name text, species text, avatar_url text, public_bio jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.id, p.household_id, p.unit_type, p.name, p.species, p.avatar_url, p.public_bio
  FROM public.pet_units AS p;
$$;
REVOKE ALL ON FUNCTION pet_private.read_pet_cards() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pet_private.read_pet_cards() TO anon, authenticated, service_role;

CREATE VIEW public.public_pet_cards WITH (security_invoker = true, security_barrier = true) AS
  SELECT id, household_id, unit_type, name, species, avatar_url, public_bio
  FROM pet_private.read_pet_cards();
REVOKE ALL ON public.public_pet_cards FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.public_pet_cards TO anon, authenticated, service_role;

COMMIT;
