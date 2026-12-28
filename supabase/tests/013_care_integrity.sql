BEGIN;
DO $test$
DECLARE
  u uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); h uuid; pet uuid; task uuid; ver uuid;
  moment timestamp:=now() AT TIME ZONE 'Asia/Shanghai'; today date:=moment::date;
  url text:='https://example.invalid/'||gen_random_uuid(); digest text; browser text:=repeat('a',64);
  snack uuid; dinner uuid; request uuid:=gen_random_uuid(); result jsonb;
BEGIN
  INSERT INTO auth.users(id) VALUES(u);
  INSERT INTO auth.sessions(id,user_id) VALUES(sid,u);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  h:=public.create_household('吃饭验收');
  pet:=public.create_pet_profile(h,'{"unit_type":"individual","name":"栗子","species":"猫"}');
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,unit_label,schedule_cron)
    VALUES(h,pet,'加餐','number','克','custom') RETURNING id,revision INTO task,ver;
  snack:=public.save_care(h,pet,task,ver,today,gen_random_uuid(),'10');
  PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid(),'5');
  UPDATE public.care_templates SET title='晚饭',schedule_cron='daily',planned_time=date_trunc('minute',moment)::time
    WHERE id=task RETURNING revision INTO ver;
  PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid(),'12',NULL,snack);
  digest:=encode(sha256(convert_to(public.issue_handover(h,pet,'栗子','猫','代管人',now()+interval '1 day',
    ARRAY[task],ARRAY[ver],NULL),'UTF8')),'hex');
  SET LOCAL ROLE service_role;
  result:=public.handover_session(digest,browser,'accept');
  IF jsonb_array_length(result->'tasks')<>1 OR result->'tasks'->0->>'done' IS NOT NULL THEN
    RAISE EXCEPTION '托管误把加餐算作晚饭'; END IF;
  PERFORM public.pet_reminder_device(u,sid,h,'on',url,'sample','test',
    (moment+interval '2 hours')::time,(moment+interval '3 hours')::time);
  IF NOT EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url)
    THEN RAISE EXCEPTION '加餐使晚饭漏提醒'; END IF;
  RESET ROLE;
  UPDATE pet_private.reminder_devices SET last_slot=NULL WHERE endpoint=url;
  SET LOCAL ROLE authenticated;
  dinner:=public.save_care(h,pet,task,ver,today,gen_random_uuid(),'40');
  dinner:=public.save_care(h,pet,task,ver,today,gen_random_uuid(),'45',NULL,dinner);
  SET LOCAL ROLE service_role;
  IF public.handover_session(digest,browser,'read')->'tasks'->0->>'done' IS NULL OR
     EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url)
    THEN RAISE EXCEPTION '更正后晚饭状态有误'; END IF;
  BEGIN
    PERFORM public.handover_session(digest,browser,'record',task,request,today,'40');
    RAISE EXCEPTION '托管重复晚饭';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  SET LOCAL ROLE authenticated;
  PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid(),NULL,NULL,dinner,true);
  SET LOCAL ROLE service_role;
  IF public.handover_session(digest,browser,'read')->'tasks'->0->>'done' IS NOT NULL OR
     NOT EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url)
    THEN RAISE EXCEPTION '撤销后晚饭未恢复待办'; END IF;
  PERFORM public.handover_session(digest,browser,'record',task,request,today,'40');
  result:=public.handover_session(digest,browser,'record',task,request,today,'40');
  IF result->'tasks'->0->>'done' IS NULL OR result->'tasks'->0->>'own'<>'1'
    THEN RAISE EXCEPTION '托管重试有误'; END IF;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid(),'50');
    RAISE EXCEPTION '家人重复晚饭';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF (SELECT count(*) FROM public.care_logs WHERE template_id=task AND on_demand AND voided_at IS NULL)<>2 OR
     (SELECT count(*) FROM public.care_logs WHERE template_id=task AND NOT on_demand AND voided_at IS NULL)<>1
    THEN RAISE EXCEPTION '有效记录数有误'; END IF;
END
$test$;

DO $test$
DECLARE
  h uuid; guest uuid:=gen_random_uuid(); inv record; candidate text;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  h:=public.create_household('只允许确认后加入','xiamen');
  SELECT * INTO STRICT inv FROM public.family_invitation(h,'issue');
  PERFORM set_config('request.jwt.claim.sub',guest::text,true);
  FOREACH candidate IN ARRAY ARRAY[inv.code,lower(left(inv.code,8)||' -　'||substr(inv.code,9))] LOOP
    BEGIN
      PERFORM public.create_household('不应误建',candidate);
      RAISE EXCEPTION '家庭邀请码可用作来源渠道';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN
      PERFORM public.create_household(candidate);
      RAISE EXCEPTION '家庭邀请码可用作家庭名称';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  IF EXISTS(SELECT FROM public.household_members WHERE user_id=guest) THEN RAISE EXCEPTION '误建家庭'; END IF;
  PERFORM public.join_family(inv.code,inv.invite_id,'小夏');
  IF NOT EXISTS(SELECT FROM public.household_members WHERE user_id=guest AND household_id=h AND role='member')
    THEN RAISE EXCEPTION '正常加入失败'; END IF;
END
$test$;
ROLLBACK;
