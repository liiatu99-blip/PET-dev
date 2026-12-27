BEGIN;
DO $test$
DECLARE
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
  h uuid; pet uuid; device_id uuid; first_slot timestamp; tpl uuid;
  moment timestamp:=now() AT TIME ZONE 'Asia/Shanghai';
  slot time:=date_trunc('minute',moment)::time;
  quiet_start time:=(moment+interval '2 hours')::time;
  quiet_end time:=(moment+interval '3 hours')::time;
  url text:='https://web.push.apple.com/'||gen_random_uuid()::text;
BEGIN
  INSERT INTO auth.users(id) VALUES(a),(b);
  INSERT INTO auth.sessions(id,user_id) VALUES(sid,a);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  h:=public.create_household('通知验收');
  pet:=public.create_pet_profile(h,'{"unit_type":"individual","name":"年糕","species":"猫"}');
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,planned_time)
    VALUES(h,pet,'喝水',slot) RETURNING id INTO tpl;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,planned_time,schedule_cron,weekday,is_active)
    VALUES(h,pet,'同一分钟的周计划',slot,'weekly',extract(isodow FROM moment),true),
      (h,pet,'按需观察',slot,'custom',NULL,true),(h,pet,'停用',slot,'daily',NULL,false),
      (h,pet,'明天',slot,'weekly',extract(isodow FROM moment)::int%7+1,true);
  BEGIN
    PERFORM public.pet_reminder_device(a,sid,h,'status');
    RAISE EXCEPTION '用户可直接访问设备';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM FROM public.claim_pet_reminders();
    RAISE EXCEPTION '客户端可以领取通知';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.finish_pet_reminder(gen_random_uuid(),moment,true);
    RAISE EXCEPTION '匿名修改推送';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.pet_reminder_device(b,sid,h,'on',url,'test','secret',quiet_start,quiet_end);
    RAISE EXCEPTION '冒用设备会话';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.pet_reminder_device(a,sid,h,'on',url,'test','secret',(moment-interval '1 hour')::time,quiet_end);
  IF EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url) THEN RAISE EXCEPTION '在免打扰期间发送'; END IF;
  PERFORM public.pet_reminder_device(a,sid,h,'on',url,'test','secret',quiet_start,quiet_end);
  SELECT d.device,d.slot INTO STRICT device_id,first_slot FROM public.claim_pet_reminders() d WHERE d.endpoint=url;
  IF EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url) THEN RAISE EXCEPTION '重复领取'; END IF;
  PERFORM public.finish_pet_reminder(device_id,first_slot,false);
  RESET ROLE;
  IF EXISTS(SELECT FROM pet_private.reminder_devices WHERE id=device_id AND next_try IS NOT NULL)
    THEN RAISE EXCEPTION '成功后仍会重试'; END IF;
  UPDATE pet_private.reminder_devices SET last_slot=NULL WHERE id=device_id;
  INSERT INTO public.care_logs(household_id,pet_unit_id,executor_user_id,executor_name,task_date,template_id)
    SELECT h,pet,b,'另一位家人',moment::date,id FROM public.care_templates WHERE household_id=h AND (id=tpl OR title='同一分钟的周计划');
  IF EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url) THEN RAISE EXCEPTION '提醒已经完成或无效的计划'; END IF;
  UPDATE public.care_logs SET voided_at=now() WHERE template_id=tpl;
  IF NOT EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url) THEN RAISE EXCEPTION '撤销后未恢复提醒'; END IF;
  PERFORM public.finish_pet_reminder(device_id,first_slot,true);
  IF EXISTS(SELECT FROM pet_private.reminder_devices WHERE id=device_id) THEN RAISE EXCEPTION '失效端点未清理'; END IF;
  PERFORM public.pet_reminder_device(a,sid,h,'on',url,'test','secret',quiet_start,quiet_end);
  DELETE FROM auth.sessions WHERE id=sid;
  IF EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url)
    THEN RAISE EXCEPTION '退出后继续发送'; END IF;
  IF EXISTS(SELECT FROM pet_private.reminder_devices WHERE session_id=sid)
    THEN RAISE EXCEPTION '旧会话设备未清理'; END IF;
END
$test$;
ROLLBACK;
