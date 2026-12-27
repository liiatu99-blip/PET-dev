-- 在已应用全部增量迁移 的隔离测试库中，以迁移角色整段执行；所有样例在最后回滚。
BEGIN;
DO $test$
DECLARE
  alice uuid := gen_random_uuid();
  bob uuid := gen_random_uuid();
  carer uuid := gen_random_uuid();
  house_a uuid;
  house_b uuid;
  pet_a uuid;
  pet_b uuid;
  tank_a uuid;
  tpl uuid;
  walk uuid;
  card jsonb;
BEGIN
  IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace
      AND relrowsecurity AND relname IN ('households','household_members','pet_units','unit_transfers',
        'care_templates','handover_grants','care_logs','walk_events','walk_participants','pet_friendships')) <> 10
  THEN RAISE EXCEPTION '十张业务表必须全部启用 RLS'; END IF;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', alice::text, true);
  BEGIN
    PERFORM public.create_household(' 　');
    RAISE EXCEPTION '空名称不应创建家庭';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  house_a := public.create_household(' 家庭甲 ', 'xm');
  IF public.create_household('重复建家') <> house_a
    OR (SELECT count(*) FROM public.households WHERE name = '家庭甲' AND source_channel = 'xm') <> 1
    OR (SELECT count(*) FROM public.household_members WHERE user_id = alice AND role = 'owner') <> 1
  THEN RAISE EXCEPTION '首次建家、户主归属或幂等检查失败'; END IF;

  INSERT INTO public.pet_units(household_id,unit_type,name,species)
    VALUES (house_a,'habitat','缸甲','水族箱') RETURNING id INTO tank_a;
  INSERT INTO public.pet_units(household_id,unit_type,name,species,current_habitat_id,private_medical_notes)
    VALUES (house_a,'individual','小橘','金鱼',tank_a,'仅家人可见') RETURNING id INTO pet_a;
  PERFORM public.transfer_pet_unit(house_a,pet_a,tank_a,NULL);
  PERFORM public.transfer_pet_unit(house_a,pet_a,NULL,tank_a);
  INSERT INTO public.care_templates(household_id,pet_unit_id,title)
    VALUES (house_a,pet_a,'喂食') RETURNING id INTO tpl;
  -- 旧版数据由迁移角色预置，验证底层每日唯一索引。
  RESET ROLE;
  INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,executor_user_id,executor_name)
    VALUES (house_a,pet_a,tpl,alice,'甲');
  BEGIN
    INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,executor_user_id,executor_name)
      VALUES (house_a,pet_a,tpl,alice,'甲');
    RAISE EXCEPTION '重复执行未被唯一约束拦截';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  SET LOCAL ROLE authenticated;
  INSERT INTO public.walk_events(host_household_id,host_pet_id,zone_name,time_slot)
    VALUES (house_a,pet_a,'测试区',now()) RETURNING id INTO walk;

  RESET ROLE;
  INSERT INTO public.household_members(household_id,user_id,role) VALUES (house_a,carer,'member');
  INSERT INTO public.handover_grants(household_id,token,caregiver_name,allowed_template_ids,expires_at)
    VALUES (house_a,gen_random_uuid()::text,'测试人',ARRAY[tpl],now()+interval '1 hour');
  SET LOCAL ROLE authenticated;
  IF NOT EXISTS (SELECT id FROM public.handover_grants WHERE household_id = house_a)
    THEN RAISE EXCEPTION '户主无法读取授权元信息'; END IF;
  BEGIN
    PERFORM token FROM public.handover_grants;
    RAISE EXCEPTION '前端不能直接读取托管令牌';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', carer::text, true);
  IF (SELECT count(*) FROM public.household_members) <> 2
    OR NOT EXISTS (SELECT FROM public.pet_units WHERE id = pet_a AND private_medical_notes='仅家人可见')
    OR EXISTS (SELECT id FROM public.handover_grants)
  THEN RAISE EXCEPTION '普通成员权限错误或发生递归'; END IF;
  UPDATE public.households SET name='越权改名' WHERE id = house_a;
  IF FOUND THEN RAISE EXCEPTION '普通成员不应修改家庭名称'; END IF;
  BEGIN
    UPDATE public.household_members SET role='owner' WHERE user_id=carer;
    RAISE EXCEPTION '普通成员不能自行提权';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', bob::text, true);
  house_b := public.create_household('家庭乙', '');
  IF NOT EXISTS (SELECT FROM public.households WHERE id=house_b AND source_channel='direct')
    OR EXISTS (SELECT FROM public.households WHERE id=house_a)
    OR EXISTS (SELECT FROM public.household_members WHERE household_id=house_a)
    OR EXISTS (SELECT FROM public.pet_units WHERE id=pet_a)
    OR EXISTS (SELECT FROM public.unit_transfers WHERE pet_unit_id=pet_a)
    OR EXISTS (SELECT FROM public.care_templates WHERE id=tpl)
    OR EXISTS (SELECT id FROM public.handover_grants WHERE household_id=house_a)
    OR EXISTS (SELECT FROM public.care_logs WHERE household_id=house_a)
    OR EXISTS (SELECT FROM public.walk_events WHERE id=walk)
  THEN RAISE EXCEPTION '跨家庭可见或默认渠道错误'; END IF;
  BEGIN
    INSERT INTO public.household_members(household_id,user_id,role) VALUES (house_a,bob,'owner');
    RAISE EXCEPTION '不能自行加入他人家庭';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.pet_units SET private_medical_notes = '错误' WHERE id=pet_a;
  IF FOUND THEN RAISE EXCEPTION '不能跨家庭更新病历'; END IF;
  BEGIN
    INSERT INTO public.pet_units(household_id,unit_type,name,species) VALUES (house_a,'group','越权','鱼');
    RAISE EXCEPTION '跨家庭插入不应成功';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.pet_units(household_id,unit_type,name,species)
    VALUES (house_b,'group','鱼群乙','鱼') RETURNING id INTO pet_b;
  BEGIN
    UPDATE public.pet_units SET current_habitat_id=tank_a WHERE id=pet_b;
    RAISE EXCEPTION '不应允许关联其他家庭的饲养环境';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.unit_transfers(pet_unit_id,to_habitat_id) VALUES (pet_b,tank_a);
    RAISE EXCEPTION '不应允许跨家庭迁移';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.care_templates(household_id,pet_unit_id,title) VALUES (house_b,pet_a,'跨家庭');
    RAISE EXCEPTION '不应允许跨家庭模板';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,task_date,executor_user_id,executor_name)
      VALUES (house_b,pet_b,tpl,current_date+1,bob,'乙');
    RAISE EXCEPTION '不应允许引用其他家庭的模板';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.walk_events(host_household_id,host_pet_id,zone_name,time_slot)
      VALUES (house_b,pet_a,'越权',now());
    RAISE EXCEPTION '不能以其他家庭的宠物发起活动';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  IF EXISTS (SELECT FROM public.public_pet_cards WHERE id=pet_a)
     OR EXISTS (SELECT FROM pet_private.read_pet_cards() WHERE id=pet_a)
  THEN RAISE EXCEPTION '其他家庭不得看到草稿'; END IF;
  PERFORM set_config('request.jwt.claim.sub', alice::text, true);
  SELECT to_jsonb(c) INTO card FROM public.public_pet_cards c WHERE c.id=pet_a;
  IF card IS NULL OR NOT (card ?& ARRAY['id','household_id','unit_type','name','species','avatar_url','public_bio'])
    OR (SELECT count(*) FROM jsonb_object_keys(card)) <> 7 OR card::text LIKE '%仅家人可见%'
  THEN RAISE EXCEPTION '名片七列白名单不符合要求'; END IF;

  PERFORM set_config('request.jwt.claim.sub', bob::text, true);
  RESET ROLE;
  INSERT INTO public.walk_participants(walk_event_id,guest_household_id,guest_pet_id) VALUES (walk,house_b,pet_b);
  INSERT INTO public.pet_friendships(pet_a_id,pet_b_id,first_met_walk_id) VALUES (pet_a,pet_b,walk);
  SET LOCAL ROLE authenticated;
  IF NOT EXISTS (SELECT FROM public.walk_participants WHERE walk_event_id=walk)
    OR NOT EXISTS (SELECT FROM public.pet_friendships WHERE pet_a_id=pet_a)
  THEN RAISE EXCEPTION '参与方应能看到自己的关系'; END IF;
  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  IF EXISTS (SELECT FROM public.walk_participants WHERE walk_event_id=walk)
    OR EXISTS (SELECT FROM public.pet_friendships WHERE pet_a_id=pet_a)
  THEN RAISE EXCEPTION '无关用户不能读取邀约或好友关系'; END IF;

  SET LOCAL ROLE anon;
  IF EXISTS (SELECT FROM public.public_pet_cards WHERE id=pet_a)
    THEN RAISE EXCEPTION '匿名用户不得读取名片草稿'; END IF;
  BEGIN
    PERFORM private_medical_notes FROM public.pet_units;
    RAISE EXCEPTION '匿名用户不应能查询底表';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.create_household('匿名建家');
    RAISE EXCEPTION '匿名用户不能建家';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
END
$test$;
ROLLBACK;
