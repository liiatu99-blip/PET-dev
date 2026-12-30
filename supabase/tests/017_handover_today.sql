BEGIN;
SET LOCAL TIME ZONE 'America/New_York';
DO $test$
DECLARE
  owner_id uuid:=gen_random_uuid(); helper uuid:=gen_random_uuid(); neighbour uuid:=gen_random_uuid();
  home uuid; outside_home uuid; pet uuid; second_pet uuid; water uuid; meal uuid; observe uuid; walk uuid; old_task uuid;
  water_v uuid; meal_v uuid; obs_v uuid; walk_v uuid; old_v uuid; log_id uuid; first_grant uuid; other_grant uuid;
  first_hash text; other_hash text; browser text:=repeat('a',64);
  today date:=(statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  midnight timestamptz:=today::timestamp AT TIME ZONE 'Asia/Shanghai';
  snapshot record; result jsonb; marker uuid;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  home:=public.create_household('交接验收');
  INSERT INTO public.pet_units(household_id,unit_type,name,species,private_medical_notes)
    VALUES(home,'individual','年糕','猫','私密病历') RETURNING id INTO pet;
  INSERT INTO public.pet_units(household_id,unit_type,name,species)
    VALUES(home,'individual','汤圆','猫') RETURNING id INTO second_pet;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title) VALUES(home,second_pet,'另一只宠物的晚餐');
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,planned_time,field_type,unit_label)
    VALUES(home,pet,'换水','10:00','number','毫升') RETURNING id,revision INTO water,water_v;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,planned_time)
    VALUES(home,pet,'晚饭','19:00') RETURNING id,revision INTO meal,meal_v;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,schedule_cron,field_type)
    VALUES(home,pet,'食欲观察','custom','text') RETURNING id,revision INTO observe,obs_v;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,schedule_cron,weekday)
    VALUES(home,pet,'散步','weekly',extract(isodow FROM today)) RETURNING id,revision INTO walk,walk_v;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,schedule_cron,weekday)
    VALUES(home,pet,'明日任务','weekly',extract(isodow FROM today+1));
  INSERT INTO public.care_templates(household_id,pet_unit_id,title)
    VALUES(home,pet,'旧安排') RETURNING id,revision INTO old_task,old_v;
  first_hash:=encode(sha256(convert_to(public.issue_handover(home,pet,'年糕','猫','小夏',now()+interval '1 day',
    ARRAY[water,observe,walk,old_task],ARRAY[water_v,obs_v,walk_v,old_v],'私下叮嘱'),'UTF8')),'hex');
  SELECT id INTO STRICT first_grant FROM public.handover_grants WHERE household_id=home;
  other_hash:=encode(sha256(convert_to(public.issue_handover(home,pet,'年糕','猫','小夏',now()+interval '2 days',
    ARRAY[walk],ARRAY[walk_v],NULL),'UTF8')),'hex');
  SELECT id INTO STRICT other_grant FROM public.handover_grants WHERE household_id=home AND id<>first_grant;
  SELECT * INTO STRICT snapshot FROM public.handover_today(home,first_grant);
  IF snapshot.claimed_at IS NOT NULL OR snapshot.recent_title IS NOT NULL OR jsonb_array_length(snapshot.plans)<>4
    OR snapshot.plans->0->>'time' IS DISTINCT FROM '10:00' OR snapshot.plans->1->>'scope' IS DISTINCT FROM 'home'
    OR to_jsonb(snapshot)::text ~ '私密病历|叮嘱|另一只宠物|明日任务|食欲观察' THEN
    RAISE EXCEPTION '未接收时的计划、时段或范围有误'; END IF;
  RESET ROLE;
  INSERT INTO public.household_members(household_id,user_id,role,display_name) VALUES(home,helper,'member','阿禾');
  INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,task_date,executor_name,on_demand,template_title)
    VALUES(home,pet,meal,today,'阿禾',true,'加餐'),(home,pet,meal,today-1,'阿禾',false,'昨晚');
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.handover_today(home,first_grant);
    RAISE EXCEPTION '匿名读到了交接';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',neighbour::text,true);
  outside_home:=public.create_household('其他家庭');
  BEGIN
    PERFORM public.handover_today(home,first_grant);
    RAISE EXCEPTION '跨家庭读取';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.handover_today(outside_home,first_grant);
    RAISE EXCEPTION '错配家庭和托管';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',helper::text,true);
  BEGIN
    PERFORM public.handover_today(home,first_grant);
    RAISE EXCEPTION '普通成员读取';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  marker:=public.change_care_claim(home,meal,meal_v,today,'claim');
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.handover_today(home,first_grant);
    RAISE EXCEPTION '托管服务能读取户主小结';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  result:=public.handover_session(first_hash,browser,'accept');
  IF result::text ~ '阿禾|晚饭|私密病历|preparing' THEN RAISE EXCEPTION '向朋友扩展了家庭信息'; END IF;
  PERFORM public.handover_session(other_hash,browser,'accept');
  PERFORM public.handover_session(first_hash,browser,'record',water,gen_random_uuid(),today,'160');
  PERFORM public.handover_session(first_hash,browser,'record',observe,gen_random_uuid(),today,'私下观察正文');
  PERFORM public.handover_session(other_hash,browser,'record',walk,gen_random_uuid(),today);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  SELECT * INTO STRICT snapshot FROM public.handover_today(home,first_grant);
  IF snapshot.recent_title IS DISTINCT FROM '食欲观察' OR snapshot.recent_extra IS NOT TRUE
    OR NOT snapshot.plans @> '[{"title":"换水","by":"friend","amount":160,"unit":"毫升","latest":false},
      {"title":"晚饭","by":null,"preparing":"阿禾"},{"title":"散步","by":"other","time":null}]'
    OR to_jsonb(snapshot)::text ~ '私下|加餐|昨晚|token|browser_digest|private_medical_notes'
    OR to_jsonb(snapshot)::text LIKE '%'||marker::text||'%' OR to_jsonb(snapshot)::text LIKE '%'||helper::text||'%'
    THEN RAISE EXCEPTION '回执归属、接手或最小投影错误'; END IF;
  SELECT id INTO STRICT log_id FROM public.care_logs WHERE handover_grant_id=first_grant AND template_id=observe;
  PERFORM public.void_handover_log(home,first_grant,log_id);
  PERFORM public.save_care(home,pet,meal,meal_v,today,gen_random_uuid());
  UPDATE public.care_templates SET title='新安排' WHERE id=old_task;
  UPDATE public.care_templates SET is_active=false WHERE id=observe;
  PERFORM public.revoke_handover(home,first_grant);
  SELECT * INTO STRICT snapshot FROM public.handover_today(home,first_grant);
  IF snapshot.recent_title IS DISTINCT FROM '换水' OR snapshot.recent_amount IS DISTINCT FROM 160
    OR snapshot.changed IS DISTINCT FROM ARRAY['食欲观察','旧安排'] OR snapshot.revoked_at IS NULL
    OR NOT snapshot.plans @> '[{"title":"换水","by":"friend","latest":true},
      {"title":"晚饭","by":"family","preparing":null,"until":null},
      {"title":"新安排","scope":"changed","by":null}]'
    THEN RAISE EXCEPTION '撤销、家庭完成、改版或停用有误'; END IF;
  SELECT id INTO STRICT log_id FROM public.care_logs WHERE handover_grant_id=first_grant AND template_id=water;
  PERFORM public.void_handover_log(home,first_grant,log_id);
  SELECT * INTO STRICT snapshot FROM public.handover_today(home,first_grant);
  IF snapshot.recent_title IS NOT NULL OR NOT snapshot.plans @> '[{"title":"换水","by":null}]' THEN
    RAISE EXCEPTION '撤销后仍显示朋友已记'; END IF;
  RESET ROLE;
  UPDATE public.handover_grants SET created_at=midnight-interval '1 day',expires_at=midnight
    WHERE id=first_grant;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.handover_today(home,first_grant);
    RAISE EXCEPTION '后来的撤销使零点已过期的托管又进入今日交接';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
END
$test$;
ROLLBACK;
