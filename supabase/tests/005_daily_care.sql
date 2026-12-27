BEGIN;
DO $test$
DECLARE
  a uuid:=gen_random_uuid(); other_uid uuid:=gen_random_uuid();
  h uuid; b uuid;
  fish uuid; old_tank uuid; new_tank uuid;
  task uuid; ver uuid; obs uuid; obs_ver uuid;
  now_cn date := (clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  then_cn timestamptz := ((now_cn-1)+time '07:30') AT TIME ZONE 'Asia/Shanghai';
  request uuid := gen_random_uuid(); original uuid; corrected uuid; entry uuid;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  h:=public.create_household('日常照护测试');
  PERFORM public.change_member(h,a,'rename','小花');
  INSERT INTO public.pet_units(household_id,unit_type,name,species)
    VALUES(h,'habitat','旧缸','水族') RETURNING id INTO old_tank;
  INSERT INTO public.pet_units(household_id,unit_type,name,species)
    VALUES(h,'habitat','新缸','水族') RETURNING id INTO new_tank;
  INSERT INTO public.pet_units(household_id,unit_type,name,species,current_habitat_id,created_at)
    VALUES(h,'group','鱼群','水族',old_tank,then_cn-interval '1 day') RETURNING id INTO fish;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,unit_label)
    VALUES(h,fish,'水温','number','°C') RETURNING id,revision INTO task,ver;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,schedule_cron)
    VALUES(h,fish,'观察','text','custom') RETURNING id,revision INTO obs,obs_ver;
  BEGIN
    INSERT INTO public.care_logs(household_id,pet_unit_id,executor_user_id,executor_name)
      VALUES(h,fish,a,'随意手填');
    RAISE EXCEPTION '不能伪造记录';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.unit_transfers(pet_unit_id,to_habitat_id) VALUES(fish,new_tank);
    RAISE EXCEPTION '不能伪造迁移';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.transfer_pet_unit(h,fish,old_tank,new_tank);
  original:=public.save_care(h,fish,task,ver,now_cn-1,request,'0',then_cn);
  IF public.save_care(h,fish,task,ver,now_cn-1,request,'0',then_cn)<>original OR
    NOT EXISTS(SELECT FROM public.care_logs WHERE id=original AND executor_user_id=a AND executor_name='小花'
      AND habitat_snapshot_id=old_tank AND habitat_name='旧缸' AND value_number=0 AND created_at=then_cn)
    THEN RAISE EXCEPTION '重试、补记或环境快照错误'; END IF;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn-1,request,NULL,then_cn);
    RAISE EXCEPTION '不同内容不能复用请求编号';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn-1,gen_random_uuid(),'1',then_cn);
    RAISE EXCEPTION '同一日计划不能重复';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn-1,gen_random_uuid(),'1');
    RAISE EXCEPTION '跨天打开的表单不能提交';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn,gen_random_uuid(),'NaN');
    RAISE EXCEPTION '非法数值';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn,gen_random_uuid(),'1',clock_timestamp()+interval '1 hour');
    RAISE EXCEPTION '未来时刻';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  UPDATE public.pet_units SET name='原缸改名' WHERE id=old_tank;
  UPDATE public.care_templates SET title='温度',unit_label='度' WHERE id=task;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn,gen_random_uuid(),'1');
    RAISE EXCEPTION '过期的模板版本';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  corrected:=public.save_care(h,fish,task,ver,now_cn-1,gen_random_uuid(),'-0.5',NULL,original);
  IF NOT EXISTS(SELECT FROM public.care_logs WHERE id=original AND superseded_by=corrected
     AND voided_at IS NOT NULL AND value_number=0)
     OR NOT EXISTS(SELECT FROM public.care_logs WHERE id=corrected AND habitat_name='旧缸'
     AND template_title='水温' AND unit_label='°C' AND value_number=-0.5 AND created_at=then_cn)
    THEN RAISE EXCEPTION '更正丢失原始值或快照'; END IF;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn-1,gen_random_uuid(),'12',NULL,original);
    RAISE EXCEPTION '不得再次修改已更正的记录';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM public.save_care(h,fish,task,ver,now_cn-1,gen_random_uuid(),NULL,NULL,corrected,true);
  IF EXISTS (SELECT FROM public.care_logs WHERE template_id=task AND voided_at IS NULL)
    THEN RAISE EXCEPTION '撤销后仍在生效'; END IF;

  request:=gen_random_uuid();
  entry:=public.save_care(h,fish,obs,obs_ver,now_cn,request,'观察一次');
  PERFORM public.save_care(h,fish,obs,obs_ver,now_cn,request,'观察一次');
  PERFORM public.save_care(h,fish,obs,obs_ver,now_cn,gen_random_uuid(),'观察两次');
  IF (SELECT count(*) FROM public.care_logs WHERE template_id=obs AND on_demand
      AND habitat_snapshot_id=new_tank)<>2 THEN RAISE EXCEPTION '按需去重或快照错误'; END IF;
  BEGIN
    PERFORM public.save_care(h,fish,obs,obs_ver,now_cn,gen_random_uuid(),'  ');
    RAISE EXCEPTION '空观察';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE public.care_templates SET schedule_cron='weekly',weekday=(extract(isodow FROM now_cn)::integer%7)+1
    WHERE id=task RETURNING revision INTO ver;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn,gen_random_uuid(),'12');
    RAISE EXCEPTION '错误的星期';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  UPDATE public.care_templates SET weekday=extract(isodow FROM now_cn) WHERE id=task RETURNING revision INTO ver;
  PERFORM public.save_care(h,fish,task,ver,now_cn,gen_random_uuid(),'12');
  UPDATE public.care_templates SET is_active=false WHERE id=obs RETURNING revision INTO obs_ver;
  BEGIN
    PERFORM public.save_care(h,fish,obs,obs_ver,now_cn,gen_random_uuid(),'新记录');
    RAISE EXCEPTION '停用后写入';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',other_uid::text,true);
  b:=public.create_household('隔壁');
  BEGIN
    PERFORM public.save_care(h,fish,obs,obs_ver,now_cn,gen_random_uuid(),'越权',NULL,entry);
    RAISE EXCEPTION '跨家庭写入';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.save_care(b,fish,task,ver,now_cn,gen_random_uuid(),'99');
    RAISE EXCEPTION '跨家庭拼接';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.save_care(h,fish,task,ver,now_cn,gen_random_uuid(),'3');
    RAISE EXCEPTION '匿名写入';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$test$;
ROLLBACK;
