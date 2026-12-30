BEGIN;
SET LOCAL TIME ZONE 'America/New_York';
DO $test$
DECLARE
  u uuid:=gen_random_uuid(); helper uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid();
  sid uuid:=gen_random_uuid(); h uuid; outside_home uuid; pet uuid; task uuid; ver uuid; prev uuid;
  moment timestamp:=clock_timestamp() AT TIME ZONE 'Asia/Shanghai'; today date:=moment::date;
  mark uuid; renewed uuid; original_end timestamptz; log_id uuid; snack uuid; grant_id uuid;
  url text:='https://example.invalid/'||gen_random_uuid(); digest text; browser text:=repeat('a',64);
  reply jsonb;
BEGIN
  IF pet_private.care_claim_deadline('2028-02-29 23:58:51+08')<>'2028-03-01 00:00:00+08' OR
     pet_private.care_claim_deadline('2028-02-29 18:55:42+08')<>'2028-02-29 19:05:42+08' THEN
    RAISE EXCEPTION '应接手十分钟且不越过北京时间零点'; END IF;
  INSERT INTO auth.users(id) VALUES(u),(helper),(other_user);
  INSERT INTO auth.sessions(id,user_id) VALUES(sid,u);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  h:=public.create_household('接手验收');
  pet:=public.create_pet_profile(h,'{"unit_type":"individual","name":"年糕","species":"猫"}');
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,planned_time)
    VALUES(h,pet,'晚饭',date_trunc('minute',moment)::time) RETURNING id,revision INTO task,ver;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '单人家庭不需接手';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  RESET ROLE;
  INSERT INTO public.household_members(household_id,user_id,role,display_name) VALUES(h,helper,'member','小北');
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today-1,'claim');
    RAISE EXCEPTION '接受了昨日页面';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today+1,'claim');
    RAISE EXCEPTION '提前接手明天';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'force');
    RAISE EXCEPTION '接受未知操作';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  UPDATE public.care_templates SET schedule_cron='custom' WHERE id=task RETURNING revision INTO ver;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '随手记不能接手';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  snack:=public.save_care(h,pet,task,ver,today,gen_random_uuid());
  UPDATE public.care_templates SET schedule_cron='weekly',weekday=extract(isodow FROM today+1)
    WHERE id=task RETURNING revision INTO ver;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '接受了其他星期的计划';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  prev:=ver;
  UPDATE public.care_templates SET weekday=extract(isodow FROM today) WHERE id=task RETURNING revision INTO ver;
  BEGIN
    PERFORM public.change_care_claim(h,task,prev,today,'claim');
    RAISE EXCEPTION '接受了旧版本';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  mark:=public.change_care_claim(h,task,ver,today,'claim');
  SELECT expires_at INTO STRICT original_end FROM public.care_claims WHERE claim_id=mark AND claimed_by=u;
  IF original_end>clock_timestamp()+interval '10 minutes' OR original_end<=clock_timestamp() OR
    public.change_care_claim(h,task,ver,today,'claim')<>mark OR
    (SELECT expires_at FROM public.care_claims WHERE claim_id=mark)<>original_end THEN
    RAISE EXCEPTION '重复接手续期或产生新编号'; END IF;
  IF EXISTS(SELECT FROM public.care_logs WHERE template_id=task AND id<>snack)
    OR public.export_pet_data()::text LIKE '%'||mark::text||'%' THEN
    RAISE EXCEPTION '接手被当成照护或进入导出'; END IF;
  BEGIN
    DELETE FROM public.care_claims WHERE claim_id=mark;
    RAISE EXCEPTION '可以直接删除接手';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM FROM public.care_claims;
    RAISE EXCEPTION '匿名可读接手';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '匿名可接手';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',other_user::text,true);
  outside_home:=public.create_household('隔壁家');
  IF EXISTS (SELECT FROM public.care_claims) THEN RAISE EXCEPTION '跨家庭可读'; END IF;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '跨家庭可接手';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.change_care_claim(outside_home,task,ver,today,'claim');
    RAISE EXCEPTION '模板与家庭错配';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',helper::text,true);
  IF NOT EXISTS (SELECT FROM public.care_claims WHERE claim_id=mark AND claimed_by=u)
    THEN RAISE EXCEPTION '同户看不到接手者'; END IF;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'release',mark);
    RAISE EXCEPTION '可以替人交回';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim',mark);
    RAISE EXCEPTION '覆盖了有效接手';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;

  -- 人已经做完的事实始终可以记录。撤销事实也不能复活之前的接手。
  log_id:=public.save_care(h,pet,task,ver,today,gen_random_uuid());
  IF EXISTS(SELECT FROM public.care_claims WHERE template_id=task) THEN RAISE EXCEPTION '打卡未清理接手'; END IF;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '接手已完成计划';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid(),NULL,NULL,log_id,true);
  IF EXISTS(SELECT FROM public.care_claims WHERE template_id=task) THEN RAISE EXCEPTION '撤销复活接手'; END IF;
  mark:=public.change_care_claim(h,task,ver,today,'claim');
  RESET ROLE;
  UPDATE public.care_claims SET expires_at=clock_timestamp() WHERE claim_id=mark;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '未核对就覆盖超时接手';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  renewed:=public.change_care_claim(h,task,ver,today,'claim',mark);
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'release',mark);
    RAISE EXCEPTION '旧页面交回了新接手';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM public.change_care_claim(h,task,ver,today,'release',renewed);
  IF EXISTS(SELECT FROM public.care_claims WHERE template_id=task) THEN RAISE EXCEPTION '未交回'; END IF;
  PERFORM public.change_care_claim(h,task,ver,today,'claim');
  UPDATE public.care_templates SET is_active=false WHERE id=task RETURNING revision INTO ver;
  IF EXISTS(SELECT FROM public.care_claims WHERE template_id=task) THEN RAISE EXCEPTION '停用未清理'; END IF;
  BEGIN
    PERFORM public.change_care_claim(h,task,ver,today,'claim');
    RAISE EXCEPTION '接手停用的模板';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  UPDATE public.care_templates SET is_active=true,schedule_cron='daily',weekday=NULL
    WHERE id=task RETURNING revision INTO ver;
  mark:=public.change_care_claim(h,task,ver,today,'claim');
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  digest:=encode(sha256(convert_to(public.issue_handover(h,pet,'年糕','猫','朋友',now()+interval '1 day',
    ARRAY[task],ARRAY[ver],NULL),'UTF8')),'hex');
  SET LOCAL ROLE service_role;
  reply:=public.handover_session(digest,browser,'accept');
  IF reply::text LIKE '%'||mark::text||'%' OR reply::text ~ '小北|claimed_by|care_claims'
    OR reply->'tasks'->0->>'done' IS NOT NULL THEN RAISE EXCEPTION '托管投影暴露接手或误判完成'; END IF;
  PERFORM public.pet_reminder_device(u,sid,h,'on',url,'sample','test',
    (moment+interval '2 hours')::time,(moment+interval '3 hours')::time);
  IF NOT EXISTS(SELECT FROM public.claim_pet_reminders() d WHERE d.endpoint=url)
    THEN RAISE EXCEPTION '接手使计划漏提醒'; END IF;
  PERFORM public.handover_session(digest,browser,'record',task,gen_random_uuid(),today);
  SET LOCAL ROLE authenticated;
  SELECT id,handover_grant_id INTO STRICT log_id,grant_id FROM public.care_logs
    WHERE template_id=task AND handover_grant_id IS NOT NULL;
  IF EXISTS(SELECT FROM public.care_claims WHERE template_id=task) THEN RAISE EXCEPTION '托管完成未清理'; END IF;
  PERFORM public.void_handover_log(h,grant_id,log_id);
  IF EXISTS(SELECT FROM public.care_claims WHERE template_id=task) THEN RAISE EXCEPTION '托管撤销复活接手'; END IF;
  PERFORM set_config('request.jwt.claim.sub',helper::text,true);
  PERFORM public.change_care_claim(h,task,ver,today,'claim');
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM public.change_member(h,helper,'remove');
  IF EXISTS(SELECT FROM public.care_claims WHERE household_id=h) THEN RAISE EXCEPTION '离家仍保留接手'; END IF;
  RESET ROLE;
  -- 前一日留下的行不应展示，也不能让新的一天需要核对过期标记。
  INSERT INTO public.household_members(household_id,user_id,role) VALUES(h,helper,'member');
  INSERT INTO public.care_claims(household_id,template_id,task_date,template_revision,claimed_by,expires_at)
    VALUES(h,task,today-1,ver,helper,today::timestamp AT TIME ZONE 'Asia/Shanghai');
  SET LOCAL ROLE authenticated;
  IF EXISTS(SELECT FROM public.care_claims WHERE template_id=task) THEN RAISE EXCEPTION '能读取昨天的接手'; END IF;
  PERFORM public.change_care_claim(h,task,ver,today,'claim');
  RESET ROLE;
  IF (SELECT count(*) FROM public.care_claims WHERE template_id=task)<>1 THEN RAISE EXCEPTION '重复保留跨日历史'; END IF;
  SET LOCAL ROLE service_role;
  PERFORM public.close_pet_account(u,h,'transfer',helper);
  RESET ROLE;
  IF EXISTS(SELECT FROM public.care_claims WHERE household_id=h) OR
    NOT EXISTS(SELECT FROM public.household_members WHERE household_id=h AND user_id=helper AND role='owner')
    THEN RAISE EXCEPTION '注销交接残留接手或影响接任人'; END IF;
END
$test$;
ROLLBACK;
