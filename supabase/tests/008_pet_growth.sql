BEGIN;
DO $test$
DECLARE
  owner_id uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); other uuid;
  h uuid; pet uuid; old_tank uuid; new_tank uuid; group_id uuid; first_id uuid; prior_id uuid;
  second_id uuid; changed_id uuid; req uuid:=gen_random_uuid(); task uuid; ver uuid; task_log uuid;
  today date:=(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  taken timestamptz; future_date date;
  profile jsonb:=jsonb_build_object('name','小鱼','species','水族','unit_type','individual',
    'birth_date',today-100,'estimated_birth',false,'sex','female','neutered',false,
    'arrived_on',today-50,'private_medical_notes','私密记录','household_id',gen_random_uuid());
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  h:=public.create_household('成长验收');
  BEGIN
    PERFORM public.create_pet_profile(h,profile,0,'克');
    RAISE EXCEPTION '允许零体重';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  IF EXISTS(SELECT FROM public.pet_units WHERE household_id=h) THEN RAISE EXCEPTION '建档未整体回滚'; END IF;
  FOREACH future_date IN ARRAY ARRAY[today+1,'infinity'::date,'-infinity'::date] LOOP
    BEGIN
      PERFORM public.create_pet_profile(h,profile || jsonb_build_object('birth_date',future_date));
      RAISE EXCEPTION '允许错误生日';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  old_tank:=public.create_pet_profile(h,jsonb_build_object('name','老缸','species','水族','unit_type','habitat','arrived_on',today));
  new_tank:=public.create_pet_profile(h,'{"name":"新缸","species":"水族","unit_type":"habitat"}');
  group_id:=public.create_pet_profile(h,'{"name":"鱼群","species":"水族","unit_type":"group","group_size":20}');
  FOREACH pet IN ARRAY ARRAY[old_tank,group_id] LOOP
    BEGIN
      PERFORM public.save_weight(h,pet,gen_random_uuid(),10,'克');
      RAISE EXCEPTION '非个体称重';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,unit_label,tracks_weight)
        VALUES(h,pet,'错误称重','number','克',true);
      RAISE EXCEPTION '非个体称重模板';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  BEGIN
    UPDATE public.pet_units SET group_size=0 WHERE id=group_id;
    RAISE EXCEPTION '允许无效群体数量';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.pet_units SET birth_date=today WHERE id=old_tank;
    RAISE EXCEPTION '环境存入生日';
  EXCEPTION WHEN check_violation THEN NULL; END;
  pet:=public.create_pet_profile(h,profile || jsonb_build_object('current_habitat_id',old_tank),3.125,'克');
  IF NOT EXISTS(SELECT FROM public.pet_units WHERE id=pet AND household_id=h AND NOT estimated_birth AND
      birth_date=today-100 AND sex='female' AND NOT neutered AND arrived_on=today-50)
    THEN RAISE EXCEPTION '基础资料未保存'; END IF;
  SELECT id INTO STRICT first_id FROM public.care_logs WHERE pet_unit_id=pet AND measurement='weight'
    AND value_number=3.125 AND executor_user_id=owner_id AND template_id IS NULL AND habitat_snapshot_id=old_tank;
  taken:=clock_timestamp();
  PERFORM public.transfer_pet_unit(h,pet,old_tank,new_tank,'成长记录测试');
  second_id:=public.save_weight(h,pet,req,3.4,'克',taken);
  IF public.save_weight(h,pet,req,3.4,'克',taken)<>second_id THEN RAISE EXCEPTION '重复提交称重'; END IF;
  BEGIN
    PERFORM public.save_weight(h,pet,req,4.5,'克',taken);
    RAISE EXCEPTION '不同内容重用请求';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.save_weight(h,pet,gen_random_uuid(),3.4,'克',clock_timestamp()+interval '1 day');
    RAISE EXCEPTION '未来称重';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  BEGIN
    PERFORM public.save_weight(h,pet,gen_random_uuid(),3.4,'克',clock_timestamp()-interval '120 days');
    RAISE EXCEPTION '早于生日的称重';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  prior_id:=public.save_weight(h,pet,gen_random_uuid(),2.2,'克',clock_timestamp()-interval '20 days');
  IF EXISTS(SELECT FROM public.care_logs WHERE id=prior_id AND habitat_snapshot_id IS NOT NULL)
    THEN RAISE EXCEPTION '建档以前的记录不应补上当前环境'; END IF;
  BEGIN
    UPDATE public.pet_units SET birth_date=today-10,arrived_on=NULL WHERE id=pet;
    RAISE EXCEPTION '已知生日晚于首次称重';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  UPDATE public.pet_units SET estimated_birth=true,birth_date=today-10 WHERE id=pet;
  UPDATE public.pet_units SET name='旧缸已改名' WHERE id=old_tank;
  changed_id:=public.save_weight(h,pet,gen_random_uuid(),3.3,'克',NULL,second_id);
  IF NOT EXISTS (SELECT FROM public.care_logs WHERE id=second_id AND voided_at IS NOT NULL AND superseded_by=changed_id)
     OR NOT EXISTS (SELECT FROM public.care_logs WHERE id=changed_id AND created_at=taken
       AND habitat_snapshot_id=old_tank AND habitat_name='老缸' AND value_number=3.3)
    THEN RAISE EXCEPTION '更正丢失原时间或当时环境'; END IF;
  PERFORM public.save_weight(h,pet,gen_random_uuid(),NULL,NULL,NULL,changed_id,true);
  IF NOT EXISTS (SELECT FROM public.care_logs WHERE id=changed_id AND voided_at IS NOT NULL)
    THEN RAISE EXCEPTION '称重撤销未生效'; END IF;
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,unit_label,tracks_weight)
    VALUES(h,pet,'每次上秤','number','克',true) RETURNING id,revision INTO task,ver;
  BEGIN
    PERFORM public.save_care(h,pet,task,ver,today,gen_random_uuid(),'-1');
    RAISE EXCEPTION '模板绕过体重校验';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  task_log:=public.save_care(h,pet,task,ver,today,gen_random_uuid(),'3.6');
  IF NOT EXISTS (SELECT FROM public.care_logs WHERE id=task_log AND measurement='weight' AND habitat_snapshot_id=new_tank)
    THEN RAISE EXCEPTION '称重模板没有进入体重曲线'; END IF;
  UPDATE public.care_templates SET tracks_weight=false,title='饲料' WHERE id=task RETURNING revision INTO ver;
  changed_id:=public.save_care(h,pet,task,ver,today,gen_random_uuid(),'3.8',NULL,task_log);
  IF NOT EXISTS (SELECT FROM public.care_logs WHERE id=changed_id AND measurement='weight' AND template_title='每次上秤')
    THEN RAISE EXCEPTION '更正改变了原始记录类型'; END IF;
  IF EXISTS(SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='public_pet_cards'
    AND column_name NOT IN ('id','household_id','unit_type','name','species','avatar_url','public_bio'))
    THEN RAISE EXCEPTION '名片意外包含家庭资料'; END IF;
  PERFORM set_config('request.jwt.claim.sub',stranger::text,true);
  other:=public.create_household('其他家庭');
  BEGIN
    PERFORM public.save_weight(h,pet,gen_random_uuid(),3,'克');
    RAISE EXCEPTION '跨家庭称重';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.create_pet_profile(h,profile);
    RAISE EXCEPTION '跨家庭建档';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.pet_units SET birth_date=today WHERE id=pet;
  IF FOUND OR EXISTS(SELECT FROM public.care_logs WHERE pet_unit_id=pet) THEN RAISE EXCEPTION '跨家庭读写'; END IF;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.save_weight(h,pet,gen_random_uuid(),2,'克');
    RAISE EXCEPTION '匿名称重';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
