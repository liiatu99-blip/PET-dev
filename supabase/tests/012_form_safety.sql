BEGIN;
DO $test$
DECLARE
  who uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  h uuid;
  pet uuid;
  request uuid := gen_random_uuid();
  add_request uuid := gen_random_uuid();
  rev uuid;
  profile jsonb := '{"unit_type":"individual","name":"汤圆","species":"猫","private_medical_notes":"家庭测试备注"}';
  tasks jsonb := '[{"title":"梳毛","field_type":"boolean","schedule_cron":"daily"}]';
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', who::text, true);
  h := public.create_household('测试建档');
  pet := public.create_pet_once(h, request, profile, 4.15, '千克');
  IF public.create_pet_once(h, request, profile, 4.15, '千克') <> pet
    OR (SELECT count(*) FROM public.pet_units WHERE household_id=h) <> 1
    OR (SELECT count(*) FROM public.care_logs WHERE household_id=h) <> 1
    THEN RAISE EXCEPTION '建档重试重复写入'; END IF;
  BEGIN
    PERFORM public.create_pet_once(h, request, profile, 5, '千克');
    RAISE EXCEPTION '同一编号提交了两份数据';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  SELECT revision INTO rev FROM public.pet_units WHERE id=pet;
  UPDATE public.pet_units SET name='汤圆儿' WHERE id=pet AND revision=rev;
  IF NOT FOUND THEN RAISE EXCEPTION '有效版本被拒绝'; END IF;
  UPDATE public.pet_units SET private_medical_notes=NULL WHERE id=pet AND revision=rev;
  IF FOUND THEN RAISE EXCEPTION '旧档案覆盖了新数据'; END IF;
  IF EXISTS (SELECT 1 FROM public.public_pet_cards c WHERE c.id=pet AND
    (to_jsonb(c) ?| ARRAY['private_medical_notes','revision'] OR to_jsonb(c)::text LIKE '%家庭测试备注%'))
    THEN RAISE EXCEPTION '公开字段越界'; END IF;
  BEGIN
    PERFORM public.create_care_templates(h, add_request, pet, tasks || '[{"title":"错误的任务"}]'::jsonb, true);
    RAISE EXCEPTION '错误的任务通过校验';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF EXISTS (SELECT FROM public.care_templates WHERE pet_unit_id=pet) OR
    EXISTS (SELECT FROM pet_private.form_receipts WHERE request_id=add_request)
    THEN RAISE EXCEPTION '批量提交没有整体回滚'; END IF;
  PERFORM public.create_care_templates(h, add_request, pet, tasks, false);
  PERFORM public.create_care_templates(h, add_request, pet, tasks, false);
  PERFORM public.create_care_templates(h, gen_random_uuid(), pet, tasks, true);
  IF (SELECT count(*) FROM public.care_templates WHERE pet_unit_id=pet) <> 1
    THEN RAISE EXCEPTION '重试和常用模板未去重'; END IF;
  PERFORM public.create_care_templates(h, gen_random_uuid(), pet, tasks, false);
  IF (SELECT count(*) FROM public.care_templates WHERE pet_unit_id=pet) <> 2
    THEN RAISE EXCEPTION '误拦截了主动添加的同名任务'; END IF;
  PERFORM set_config('request.jwt.claim.sub', stranger::text, true);
  IF EXISTS (SELECT FROM pet_private.form_receipts WHERE household_id=h)
    THEN RAISE EXCEPTION '跨户读取回执'; END IF;
  BEGIN
    PERFORM public.create_pet_once(h, request, profile, 4.15, '千克');
    RAISE EXCEPTION '跨户复用回执';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.create_care_templates(public.create_household('外人'), gen_random_uuid(), pet, tasks, false);
    RAISE EXCEPTION '为另一户添加任务';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.create_pet_once(h, request, profile);
    RAISE EXCEPTION '匿名建档';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.create_care_templates(h, add_request, pet, tasks, false);
    RAISE EXCEPTION '匿名创建任务';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$test$;
ROLLBACK;
