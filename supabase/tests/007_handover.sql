BEGIN;
DO $test$
DECLARE
  owner_id uuid:=gen_random_uuid(); member_id uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  h uuid; other uuid; pet uuid; tank uuid; not_ours uuid; fish uuid; feed uuid; notes uuid; hidden uuid;
  f_ver uuid; n_ver uuid; x_ver uuid; other_ver uuid; invite record;
  expiry timestamptz:=clock_timestamp()+interval '1 day';
  today date:=(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  secret text; digest text; proof text:=repeat('a',64); g uuid; state jsonb;
  req uuid:=gen_random_uuid(); entry uuid; invalid text;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
  other:=public.create_household('其他家庭');
  INSERT INTO public.pet_units(household_id,name,unit_type,species)
    VALUES(other,'别家的鱼','individual','水族') RETURNING id INTO fish;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title)
    VALUES(other,fish,'不属于本家庭') RETURNING id,revision INTO not_ours,other_ver;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  h:=public.create_household('托管验收');
  INSERT INTO public.pet_units(household_id,name,unit_type,species)
    VALUES(h,'隔离缸','habitat','水族') RETURNING id INTO tank;
  INSERT INTO public.pet_units(household_id,name,unit_type,species,current_habitat_id,private_medical_notes,public_bio)
    VALUES(h,'灯鱼群','group','水族',tank,'不能给朋友看','{"intro":"家庭草稿"}') RETURNING id INTO pet;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,unit_label)
    VALUES(h,pet,'喂食','number','克') RETURNING id,revision INTO feed,f_ver;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,schedule_cron)
    VALUES(h,pet,'观察','text','custom') RETURNING id,revision INTO notes,n_ver;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title)
    VALUES(h,pet,'家庭自用') RETURNING id,revision INTO hidden,x_ver;
  SELECT * INTO invite FROM public.family_invitation(h,'issue');
  PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
  PERFORM public.join_family(invite.code,invite.invite_id,'冬冬');
  BEGIN
    PERFORM public.issue_handover(h,pet,'灯鱼群','水族','小夏',expiry,ARRAY[feed],ARRAY[f_ver],NULL);
    RAISE EXCEPTION '普通成员签发';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  BEGIN
    PERFORM public.issue_handover(h,pet,'灯鱼群','水族','小夏',expiry,ARRAY[feed,not_ours],ARRAY[f_ver,other_ver],NULL);
    RAISE EXCEPTION '夹带跨家庭任务';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.issue_handover(h,pet,'灯鱼群','水族','小夏',expiry,ARRAY[feed],ARRAY[gen_random_uuid()],NULL);
    RAISE EXCEPTION '签发时未校验版本';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.issue_handover(h,pet,'灯鱼群','水族','小夏',now(),ARRAY[feed],ARRAY[f_ver],NULL);
    RAISE EXCEPTION '已到期授权';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;

  secret:=public.issue_handover(h,pet,'灯鱼群','水族','小夏',expiry,ARRAY[feed,notes],ARRAY[f_ver,n_ver],'请少量喂食');
  digest:=encode(sha256(convert_to(secret,'UTF8')),'hex');
  SELECT id INTO STRICT g FROM public.handover_grants WHERE household_id=h AND template_titles=ARRAY['喂食','观察'];
  IF has_column_privilege('authenticated','public.handover_grants','token','SELECT') OR
      has_column_privilege('authenticated','public.handover_grants','browser_digest','SELECT') OR
      has_table_privilege('authenticated','public.handover_grants','UPDATE') THEN RAISE EXCEPTION '可直接读取或篡改授权'; END IF;
  BEGIN
    PERFORM public.handover_session(digest,proof,'accept');
    RAISE EXCEPTION '登录用户绕开服务端';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
  IF EXISTS(SELECT id FROM public.handover_grants WHERE id=g) THEN RAISE EXCEPTION '普通成员读到授权'; END IF;
  BEGIN
    PERFORM public.revoke_handover(h,g);
    RAISE EXCEPTION '普通成员撤销';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
  BEGIN
    PERFORM public.revoke_handover(other,g);
    RAISE EXCEPTION '别家户主撤销';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.handover_session(digest,proof,'read');
    RAISE EXCEPTION '匿名直接读取';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE service_role;
  IF NOT EXISTS(SELECT FROM public.handover_grants WHERE id=g AND token=digest AND token<>secret)
    THEN RAISE EXCEPTION '未存摘要'; END IF;
  state:=public.handover_session(digest,proof,'read');
  IF state->'accepted'<>'false'::jsonb OR state ?| ARRAY['instructions','pet','tasks'] THEN RAISE EXCEPTION '预览泄露'; END IF;
  BEGIN
    PERFORM public.handover_session(digest,proof,'record',feed,req,today,'1');
    RAISE EXCEPTION '未接收先记';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  state:=public.handover_session(digest,proof,'accept');
  IF state->'accepted'<>'true'::jsonb OR jsonb_array_length(state->'tasks')<>2 OR
     state::text ~ '病历|不能给朋友看|家庭草稿|家庭自用|隔离缸|medical|birth_date|avatar_url|breed|household|executor|token'
    THEN RAISE EXCEPTION '超出授权范围'; END IF;
  BEGIN
    PERFORM public.handover_session(digest,repeat('b',64),'accept');
    RAISE EXCEPTION '第二个浏览器也能领取';
  EXCEPTION WHEN SQLSTATE 'PT410' THEN NULL; END;
  BEGIN
    PERFORM public.handover_session(digest,proof,'record',hidden,req,today,NULL);
    RAISE EXCEPTION '未授权任务可提交';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.handover_session(digest,proof,'record',feed,req,today-1,'7');
    RAISE EXCEPTION '可补填历史';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  FOREACH invalid IN ARRAY ARRAY['','1.12345','1e6','无限','NaN'] LOOP
    BEGIN
      PERFORM public.handover_session(digest,proof,'record',feed,req,today,invalid);
      RAISE EXCEPTION '无效数值';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  state:=public.handover_session(digest,proof,'record',feed,req,today,'1.25');
  PERFORM public.handover_session(digest,proof,'record',feed,req,today,'1.25');
  IF state#>>'{tasks,0,own}'<>'1' THEN RAISE EXCEPTION '提交进度错误'; END IF;
  SELECT id INTO STRICT entry FROM public.care_logs WHERE handover_grant_id=g AND executor_user_id IS NULL
    AND executor_name='小夏' AND habitat_snapshot_id=tank AND habitat_name='隔离缸' AND value_number=1.25;
  BEGIN
    PERFORM public.handover_session(digest,proof,'record',feed,gen_random_uuid(),today,'2.5');
    RAISE EXCEPTION '计划任务重复';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  req:=gen_random_uuid();
  PERFORM public.handover_session(digest,proof,'record',notes,req,today,'第一笔观察');
  PERFORM public.handover_session(digest,proof,'record',notes,req,today,'第一笔观察');
  state:=public.handover_session(digest,proof,'record',notes,gen_random_uuid(),today,'第二笔观察');
  IF state#>>'{tasks,1,own}'<>'2' OR state::text LIKE '%笔观察%' THEN RAISE EXCEPTION '按需去重或值隔离错误'; END IF;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
  BEGIN
    PERFORM public.void_handover_log(other,g,entry);
    RAISE EXCEPTION '跨家庭撤销误记';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM public.void_handover_log(h,g,entry);
  PERFORM public.void_handover_log(h,g,entry);
  IF NOT EXISTS (SELECT FROM public.care_logs WHERE id=entry AND voided_at IS NOT NULL)
    THEN RAISE EXCEPTION '撤销未留痕'; END IF;
  PERFORM public.save_care(h,pet,feed,f_ver,today,gen_random_uuid(),'2');
  UPDATE public.care_templates SET title='变更后的私密任务' WHERE id=notes;
  SET LOCAL ROLE service_role;
  state:=public.handover_session(digest,proof,'read');
  IF jsonb_array_length(state->'tasks')<>1 OR state#>>'{tasks,0,own}'<>'0' OR state#>>'{tasks,0,done}' IS NULL
    THEN RAISE EXCEPTION '变更后仍可见或未同步家人完成状态'; END IF;
  BEGIN
    PERFORM public.handover_session(digest,proof,'record',notes,gen_random_uuid(),today,'继续记录');
    RAISE EXCEPTION '变更后仍可提交';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  UPDATE public.handover_grants SET expires_at=clock_timestamp()-interval '1 second' WHERE id=g;
  BEGIN
    PERFORM public.handover_session(digest,proof,'record',feed,gen_random_uuid(),today,'4');
    RAISE EXCEPTION '到期仍能提交';
  EXCEPTION WHEN SQLSTATE 'PT410' THEN NULL; END;
  UPDATE public.handover_grants SET expires_at=expiry WHERE id=g;
  SET LOCAL ROLE authenticated;
  PERFORM public.revoke_handover(h,g);
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.handover_session(digest,proof,'read');
    RAISE EXCEPTION '撤销仍能读';
  EXCEPTION WHEN SQLSTATE 'PT410' THEN NULL; END;
END $test$;
ROLLBACK;
