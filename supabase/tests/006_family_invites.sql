BEGIN;
DO $test$
DECLARE
  owner_id uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid();
  h uuid; pet uuid; task uuid; ver uuid; log_id uuid; invite record; tmp record;
  today date:=(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  h:=public.create_household('三只猫');
  INSERT INTO public.pet_units(household_id,unit_type,name,species,private_medical_notes)
    VALUES (h,'individual','年糕','猫','仅家庭可读') RETURNING id INTO pet;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title)
    VALUES (h,pet,'梳毛') RETURNING id,revision INTO task,ver;
  log_id:=public.save_care(h,pet,task,ver,today,gen_random_uuid());
  SELECT * INTO invite FROM public.family_invitation(h,'issue');
  IF invite.code IS NULL OR EXISTS (SELECT FROM public.family_invitation(h) WHERE code IS NOT NULL)
    THEN RAISE EXCEPTION '只有首次签发可见'; END IF;
  BEGIN
    PERFORM FROM pet_private.family_invites;
    RAISE EXCEPTION '客户端直读邀请';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.family_invitation(h,'revoke',invite.invite_id);
  PERFORM set_config('request.jwt.claim.sub',guest::text,true);
  BEGIN
    PERFORM public.join_family(invite.code,invite.invite_id,'小小');
    RAISE EXCEPTION '撤销邀请仍能用';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  SELECT * INTO invite FROM public.family_invitation(h,'issue');
  RESET ROLE;
  UPDATE pet_private.family_invites SET expires_at=now()-interval '1 minute' WHERE household_id=h;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',guest::text,true);
  BEGIN
    PERFORM public.join_family(invite.code,invite.invite_id,'小小');
    RAISE EXCEPTION '过期邀请仍能用';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  SELECT * INTO invite FROM public.family_invitation(h,'issue');
  BEGIN
    PERFORM public.join_family(invite.code,invite.invite_id,'重复');
    RAISE EXCEPTION '已有家庭的账户加入';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',guest::text,true);
  SELECT * INTO tmp FROM public.join_family(invite.code);
  IF tmp.family_name<>'三只猫' OR EXISTS(SELECT FROM public.pet_units WHERE id=pet) THEN
    RAISE EXCEPTION '确认前已授权或预览错误'; END IF;
  PERFORM public.join_family(invite.code,tmp.invite_id,'小小');
  IF NOT EXISTS (SELECT FROM public.household_members WHERE user_id=guest AND role='member' AND display_name='小小')
    OR NOT EXISTS(SELECT FROM public.pet_units WHERE id=pet AND private_medical_notes='仅家庭可读')
    THEN RAISE EXCEPTION '加入家庭失败'; END IF;
  BEGIN
    PERFORM public.family_invitation(h,'issue');
    RAISE EXCEPTION '普通成员邀请';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.change_member(h,owner_id,'remove');
    RAISE EXCEPTION '移除户主';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid(),NULL,NULL,log_id,true);
    RAISE EXCEPTION '撤销他人记录';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',stranger::text,true);
  BEGIN
    PERFORM public.join_family(invite.code,tmp.invite_id,'小林');
    RAISE EXCEPTION '重复使用邀请';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  BEGIN
    PERFORM public.change_member(h,owner_id,'remove');
    RAISE EXCEPTION '户主退出';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.change_member(h,guest,'remove');
  SELECT * INTO invite FROM public.family_invitation(h,'issue');
  PERFORM set_config('request.jwt.claim.sub',guest::text,true);
  IF EXISTS(SELECT FROM public.care_logs WHERE id=log_id) OR EXISTS(SELECT FROM public.public_pet_cards WHERE id=pet)
    OR EXISTS(SELECT FROM public.pet_units WHERE id=pet) THEN RAISE EXCEPTION '移除后数据泄漏'; END IF;
  BEGIN
    PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid());
    RAISE EXCEPTION '移除后可写';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.join_family(invite.code,invite.invite_id,'小小');
  PERFORM public.change_member(h,guest,'remove');
  IF EXISTS (SELECT FROM public.household_members WHERE user_id=guest) THEN RAISE EXCEPTION '无法主动退出'; END IF;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.join_family(invite.code);
    RAISE EXCEPTION '未登录查看邀请';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$test$;
ROLLBACK;
