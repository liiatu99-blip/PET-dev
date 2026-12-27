BEGIN;

-- 一条语句生成同一快照，避免默认分页截断旧记录。仅使用当前账户及其 RLS 权限。
-- 户主拿到全家档案，普通成员只导出自己的记录。授权令牌、设备摘要、其他账号 ID 均不在投影里。
CREATE FUNCTION public.export_pet_data()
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
    'handovers', ARRAY(SELECT to_jsonb(g) FROM (
      SELECT id,pet_unit_id,caregiver_name,allowed_template_ids,template_titles,instructions,
        created_at,claimed_at,expires_at,revoked_at
      FROM public.handover_grants WHERE household_id=(SELECT home FROM me WHERE role='owner') ORDER BY created_at,id
    ) g)
  );
$$;
REVOKE ALL ON FUNCTION public.export_pet_data FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.export_pet_data TO authenticated;

-- 删除 Auth 身份后，已签发的 JWT 在到期前仍可能被网关接受。
-- 通过 PostgREST 建家、受邀入户时，在已有的用户互斥锁内再验证账户仍存在。
CREATE FUNCTION pet_private.require_live_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF nullif(current_setting('request.jwt.claims',true),'') IS NOT NULL AND
    NOT EXISTS (SELECT FROM auth.users WHERE id=NEW.user_id)
  THEN RAISE insufficient_privilege; END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pet_private.require_live_account FROM PUBLIC,anon,authenticated;
CREATE TRIGGER check_live_account BEFORE INSERT ON public.household_members
  FOR EACH ROW EXECUTE FUNCTION pet_private.require_live_account();

-- 与托管签发串行化。若交接已完成，旧户主不能在撤销后补发新链接。
CREATE FUNCTION pet_private.guard_grant_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF nullif(current_setting('request.jwt.claims',true),'') IS NOT NULL AND auth.uid() IS NOT NULL THEN
    PERFORM FROM public.household_members WHERE household_id=NEW.household_id AND user_id=auth.uid() AND role='owner' FOR SHARE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pet_private.guard_grant_owner FROM PUBLIC,anon,authenticated;
CREATE TRIGGER check_grant_owner BEFORE INSERT ON public.handover_grants
  FOR EACH ROW EXECUTE FUNCTION pet_private.guard_grant_owner();

-- 只有完成密码复验的服务端可以调用。影响范围必须与用户看到的确认页一致。
-- 交接、匿名化及 Auth 删除在同一事务完成，任何外键失败均回滚。
CREATE FUNCTION public.close_pet_account(p_user uuid, p_home uuid, p_effect text, p_successor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  current_home uuid;
  actor_role text;
  remaining integer;
  effect text;
BEGIN
  IF p_user IS NULL THEN RAISE insufficient_privilege; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text,0));
  PERFORM FROM auth.users WHERE id=p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;

  SELECT household_id INTO current_home FROM public.household_members WHERE user_id=p_user;
  IF current_home IS DISTINCT FROM p_home OR (SELECT count(*) FROM public.household_members WHERE user_id=p_user)>1
  THEN RAISE SQLSTATE 'PT409' USING MESSAGE='家庭关系已变化，请重新确认。'; END IF;
  IF current_home IS NULL THEN
    effect := 'empty';
  ELSE
    -- 先锁成员，再锁尚未使用的邀请。阻止注销窗口内有新成员加入。
    PERFORM FROM public.household_members WHERE household_id=p_home ORDER BY user_id FOR UPDATE;
    PERFORM FROM pet_private.family_invites WHERE household_id=p_home FOR UPDATE;
    SELECT role INTO actor_role FROM public.household_members WHERE household_id=p_home AND user_id=p_user;
    IF actor_role IS NULL THEN RAISE SQLSTATE 'PT409' USING MESSAGE='家庭关系已变化。'; END IF;
    SELECT count(*) INTO remaining FROM public.household_members WHERE household_id=p_home AND user_id<>p_user;
    effect := CASE WHEN actor_role='member' THEN 'member' WHEN remaining=0 THEN 'solo' ELSE 'transfer' END;
  END IF;
  IF p_effect IS DISTINCT FROM effect OR (effect='transfer') IS DISTINCT FROM (p_successor IS NOT NULL)
  THEN RAISE SQLSTATE 'PT409' USING MESSAGE='家庭成员有变动，请重新确认。'; END IF;

  IF effect='solo' THEN
    DELETE FROM public.care_logs WHERE household_id=p_home;
    DELETE FROM public.unit_transfers WHERE pet_unit_id IN (SELECT id FROM public.pet_units WHERE household_id=p_home);
    DELETE FROM public.pet_units WHERE household_id=p_home AND unit_type<>'habitat';
    DELETE FROM public.households WHERE id=p_home;
  ELSIF effect IN ('transfer','member') THEN
    IF effect='transfer' THEN
      UPDATE public.household_members SET role='owner'
        WHERE household_id=p_home AND user_id=p_successor AND role='member';
      IF NOT FOUND THEN RAISE SQLSTATE 'PT409' USING MESSAGE='请选择仍在家里的成员。'; END IF;
      DELETE FROM pet_private.family_invites WHERE household_id=p_home;
      UPDATE public.handover_grants SET revoked_at=clock_timestamp()
        WHERE household_id=p_home AND revoked_at IS NULL AND expires_at>clock_timestamp();
    END IF;
    DELETE FROM public.household_members WHERE household_id=p_home AND user_id=p_user;
  END IF;
  -- 也处理用户之前退出过的家庭。共享照护事实仍可追溯，清除执行者关联。
  UPDATE public.care_logs SET executor_user_id=NULL,executor_name='已注销家人',request_id=NULL
    WHERE executor_user_id=p_user;
  DELETE FROM auth.users WHERE id=p_user;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END
$$;
REVOKE ALL ON FUNCTION public.close_pet_account FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.close_pet_account TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
