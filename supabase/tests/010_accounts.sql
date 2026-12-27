BEGIN;
DO $test$
DECLARE
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  h uuid; pet uuid; tank uuid; gift uuid; bundle jsonb;
BEGIN
  INSERT INTO auth.users(id) VALUES(a),(b),(outsider);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  h:=public.create_household('账号验收');
  tank:=public.create_pet_profile(h,'{"unit_type":"habitat","name":"草缸","species":"水族"}');
  pet:=public.create_pet_profile(h,jsonb_build_object('unit_type','individual','name','年糕','species','水族',
    'current_habitat_id',tank,'private_medical_notes','仅本户病历'));
  PERFORM public.transfer_pet_unit(h,pet,tank,NULL,'迁移');
  RESET ROLE;
  INSERT INTO public.household_members(household_id,user_id,role) VALUES(h,b,'member');
  INSERT INTO public.care_logs(household_id,pet_unit_id,executor_user_id,executor_name,habitat_snapshot_id)
    VALUES(h,pet,a,'原户主',tank),(h,pet,b,'接任人',NULL);
  INSERT INTO public.handover_grants(household_id,token,caregiver_name,allowed_template_ids,expires_at,browser_digest)
    VALUES(h,gen_random_uuid()::text,'阿南','{}',now()+interval '1 hour','敏感摘要') RETURNING id INTO gift;
  SET LOCAL ROLE authenticated;
  bundle:=public.export_pet_data();
  IF jsonb_array_length(bundle->'pets')<>2 OR jsonb_array_length(bundle->'logs')<>2
    OR jsonb_array_length(bundle->'transfers')<>1 OR jsonb_array_length(bundle->'handovers')<>1
    OR bundle::text NOT LIKE '%仅本户病历%' OR bundle::text ~ 'token|敏感摘要|browser_digest|request_id|executor_user_id'
  THEN RAISE EXCEPTION '户主导出投影有误'; END IF;
  PERFORM set_config('request.jwt.claim.sub',b::text,true);
  bundle:=public.export_pet_data();
  IF jsonb_array_length(bundle->'logs')<>1 OR jsonb_array_length(bundle->'handovers')<>0
     OR bundle::text ~ '仅本户病历|原户主|敏感摘要' THEN RAISE EXCEPTION '成员导出越界'; END IF;
  PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
  IF public.export_pet_data()::text ~ '年糕|病历|原户主|接任人' THEN RAISE EXCEPTION '跨户导出'; END IF;
  BEGIN
    PERFORM public.close_pet_account(a,h,'transfer',b);
    RAISE EXCEPTION '登录用户直接调用注销函数';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.export_pet_data();
    RAISE EXCEPTION '匿名导出';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.close_pet_account(a,h,'solo',NULL);
    RAISE EXCEPTION '成员变化后误删家庭';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.close_pet_account(a,h,'transfer',outsider);
    RAISE EXCEPTION '转交给家庭之外的账户';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM public.close_pet_account(a,h,'transfer',b);
  RESET ROLE;
  IF EXISTS(SELECT FROM auth.users WHERE id=a)
    OR NOT EXISTS(SELECT FROM public.household_members WHERE household_id=h AND role='owner' AND user_id=b)
    OR NOT EXISTS(SELECT FROM public.care_logs WHERE household_id=h AND executor_name='已注销家人' AND executor_user_id IS NULL)
    OR EXISTS(SELECT FROM public.handover_grants WHERE id=gift AND revoked_at IS NULL)
  THEN RAISE EXCEPTION '户主交接、记录匿名化或托管失效不完整'; END IF;
  INSERT INTO public.household_members(household_id,user_id,role) VALUES(h,outsider,'member');
  PERFORM public.close_pet_account(outsider,h,'member',NULL);
  IF NOT EXISTS(SELECT FROM public.pet_units WHERE id=pet) OR
    NOT EXISTS(SELECT FROM public.household_members WHERE household_id=h AND role='owner' AND user_id=b)
  THEN RAISE EXCEPTION '普通成员注销影响到家人'; END IF;
  PERFORM public.close_pet_account(b,h,'solo',NULL);
  outsider:=gen_random_uuid();
  INSERT INTO auth.users(id) VALUES(outsider);
  PERFORM public.close_pet_account(outsider,NULL,'empty',NULL);
  IF EXISTS(SELECT FROM public.households WHERE id=h) OR EXISTS(SELECT FROM public.care_logs WHERE household_id=h)
    OR EXISTS(SELECT FROM public.pet_units WHERE household_id=h) OR EXISTS(SELECT FROM auth.users WHERE id IN (a,b,outsider))
  THEN RAISE EXCEPTION '仍有孤立数据'; END IF;
END
$test$;
ROLLBACK;
