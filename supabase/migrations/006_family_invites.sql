-- 每户一个待使用邀请。明码只在生成时返回，校验、失效和入户都在数据库内完成。
BEGIN;
CREATE TABLE pet_private.family_invites (
  household_id uuid PRIMARY KEY REFERENCES public.households(id) ON DELETE CASCADE,
  id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  fingerprint bytea UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL
);
ALTER TABLE pet_private.family_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pet_private.family_invites FROM PUBLIC, anon, authenticated;

CREATE FUNCTION pet_private.family_invitation(p_home uuid, p_action text, p_expected uuid)
RETURNS TABLE(invite_id uuid, expires_at timestamptz, code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  secret text;
BEGIN
  PERFORM FROM public.household_members m WHERE m.household_id=p_home AND m.user_id=auth.uid()
    AND m.role='owner' FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF p_action='issue' THEN
    DELETE FROM pet_private.family_invites i WHERE i.household_id=p_home AND i.expires_at<=clock_timestamp();
    IF EXISTS (SELECT FROM pet_private.family_invites i WHERE i.household_id=p_home) THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE='已有可用邀请，请先撤销。';
    END IF;
    secret := upper(left(replace(gen_random_uuid()::text,'-',''),24));
    INSERT INTO pet_private.family_invites(household_id,fingerprint,expires_at)
      VALUES (p_home,sha256(convert_to(secret,'UTF8')),clock_timestamp()+interval '24 hours');
  ELSIF p_action='revoke' THEN
    DELETE FROM pet_private.family_invites i WHERE i.household_id=p_home AND i.id=p_expected;
    IF NOT FOUND THEN RAISE SQLSTATE 'PT409' USING MESSAGE='邀请已失效，请刷新查看。'; END IF;
  ELSIF p_action IS DISTINCT FROM 'status' THEN
    RAISE invalid_parameter_value;
  END IF;
  RETURN QUERY SELECT i.id, i.expires_at, secret FROM pet_private.family_invites i
    WHERE i.household_id=p_home AND i.expires_at>clock_timestamp();
END
$$;

-- 入户明确分两步。预览仅向持码人返回家庭名称与本次邀请标识。
CREATE FUNCTION pet_private.join_family(p_code text, p_confirm uuid, p_name text)
RETURNS TABLE(invite_id uuid, family_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  invite pet_private.family_invites;
  nickname text := btrim(p_name, E' \t\r\n　');
BEGIN
  IF uid IS NULL THEN RAISE insufficient_privilege; END IF;
  -- 与 001 的首次建家使用相同的账户锁，两个页面同时操作也只加入一个家庭。
  PERFORM pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  IF EXISTS (SELECT FROM public.household_members m WHERE m.user_id=uid) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='当前账号已有家庭，不能重复加入。';
  END IF;
  SELECT * INTO invite FROM pet_private.family_invites i
    WHERE i.fingerprint=sha256(convert_to(upper(btrim(p_code)),'UTF8')) FOR UPDATE;
  IF NOT FOUND OR invite.expires_at<=clock_timestamp() OR (p_confirm IS NOT NULL AND invite.id<>p_confirm) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='邀请码无效、已用完或已过期，请向户主索取新邀请。';
  END IF;
  IF p_confirm IS NOT NULL THEN
    IF nickname IS NULL OR char_length(nickname) NOT BETWEEN 1 AND 16 OR nickname ~ '[[:cntrl:]]'
       OR nickname IN ('户主','家人') THEN RAISE invalid_parameter_value; END IF;
    IF EXISTS (SELECT FROM public.household_members m WHERE m.household_id=invite.household_id
      AND m.display_name=nickname) THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE='家里已有这个称呼，请换一个。';
    END IF;
    INSERT INTO public.household_members(household_id,user_id,role,display_name)
      VALUES (invite.household_id,uid,'member',nickname);
    DELETE FROM pet_private.family_invites i WHERE i.id=invite.id;
  END IF;
  RETURN QUERY SELECT invite.id, h.name FROM public.households h WHERE h.id=invite.household_id;
END
$$;

CREATE UNIQUE INDEX household_distinct_names ON public.household_members(household_id,display_name)
  WHERE display_name IS NOT NULL;
CREATE FUNCTION pet_private.change_member(p_home uuid, p_member uuid, p_action text, p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  nickname text := btrim(p_name, E' \t\r\n　');
BEGIN
  IF uid IS NULL THEN RAISE insufficient_privilege; END IF;
  IF p_action='rename' AND p_member=uid THEN
    IF nickname IS NULL OR char_length(nickname) NOT BETWEEN 1 AND 16 OR nickname ~ '[[:cntrl:]]'
      OR nickname IN ('户主','家人') THEN RAISE invalid_parameter_value; END IF;
    UPDATE public.household_members SET display_name=nickname WHERE household_id=p_home AND user_id=uid;
  ELSIF p_action='remove' AND (p_member=uid OR pet_private.is_household_member(p_home,true)) THEN
    DELETE FROM public.household_members WHERE household_id=p_home AND user_id=p_member AND role='member';
  ELSE
    RAISE insufficient_privilege;
  END IF;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END
$$;

CREATE FUNCTION public.family_invitation(p_home uuid, p_action text DEFAULT 'status', p_expected uuid DEFAULT NULL)
RETURNS TABLE(invite_id uuid, expires_at timestamptz, code text)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT * FROM pet_private.family_invitation(p_home,p_action,p_expected);
$$;
CREATE FUNCTION public.join_family(p_code text, p_confirm uuid DEFAULT NULL, p_name text DEFAULT NULL)
RETURNS TABLE(invite_id uuid, family_name text)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT * FROM pet_private.join_family(p_code,p_confirm,p_name);
$$;
CREATE FUNCTION public.change_member(p_home uuid, p_member uuid, p_action text, p_name text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT pet_private.change_member(p_home,p_member,p_action,p_name);
$$;
REVOKE ALL ON FUNCTION public.family_invitation, pet_private.family_invitation, public.join_family,
  pet_private.join_family, public.change_member, pet_private.change_member FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.family_invitation, pet_private.family_invitation, public.join_family,
  pet_private.join_family, public.change_member, pet_private.change_member TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
