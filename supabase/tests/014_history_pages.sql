BEGIN;
DO $test$
DECLARE
  u uuid:=gen_random_uuid(); h uuid; pet uuid; other uuid; t uuid; foreign_home uuid; outside uuid;
  today date:=(now() AT TIME ZONE 'Asia/Shanghai')::date;
  top_id uuid; row30 uuid; row31 uuid; transfer uuid; cursor_id uuid; cursor_kind text;
  seen uuid[]:='{}'; page_row record; amount integer; stats record;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  h:=public.create_household('历史分页');
  pet:=public.create_pet_profile(h,'{"unit_type":"individual","name":"泡泡","species":"水族"}');
  other:=public.create_pet_profile(h,'{"unit_type":"individual","name":"圆圆","species":"猫"}');
  INSERT INTO public.care_templates(household_id,pet_unit_id,title,field_type,unit_label,schedule_cron)
    VALUES(h,pet,'水温','number','°C','custom') RETURNING id INTO t;
  RESET ROLE;
  INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,task_date,created_at,logged_at,on_demand,
    template_title,record_type,unit_label,value_number,executor_name,executor_user_id)
    SELECT h,pet,t,today-i,(today-i)::timestamp AT TIME ZONE 'Asia/Shanghai',now(),true,
      '水温','number','°C',CASE WHEN i=371 THEN -8 WHEN i=338 THEN 9999 ELSE i END,'户主',u
    FROM generate_series(0,1094) i;
  SELECT id INTO top_id FROM public.care_logs WHERE pet_unit_id=pet AND task_date=today;
  UPDATE public.care_logs SET voided_at=now(),superseded_by=top_id WHERE pet_unit_id=pet AND task_date=today-29;
  INSERT INTO public.unit_transfers(pet_unit_id,transferred_at,note)
    VALUES(pet,((today-1)+time '12:00') AT TIME ZONE 'Asia/Shanghai','换缸') RETURNING id INTO transfer;
  -- 同一微秒、无录入时间的旧记录也需要确定的顺序。
  INSERT INTO public.care_logs(household_id,pet_unit_id,task_date,created_at,executor_name)
    SELECT h,other,today,NULL,'家人' FROM generate_series(1,62);
  SET LOCAL ROLE authenticated;
  IF (SELECT count(*) FROM public.pet_history_page(h,pet))<>31 OR
     NOT EXISTS(SELECT FROM public.pet_history_page(h,pet) WHERE entry_id=top_id AND corrected)
    THEN RAISE EXCEPTION '首屏限制或跨页更正标识错误'; END IF;
  IF (SELECT entry_id FROM public.pet_history_page(h,pet) OFFSET 1 LIMIT 1)<>transfer OR
     (SELECT count(*) FROM public.pet_history_page(h,pet,p_moves_only=>true))<>1
    THEN RAISE EXCEPTION '迁移和照护混排错误'; END IF;
  SELECT entry_id INTO row30 FROM public.pet_history_page(h,pet) OFFSET 29 LIMIT 1;
  SELECT entry_id INTO row31 FROM public.pet_history_page(h,pet,row30,'log') LIMIT 1;
  IF row31 IS NULL OR (SELECT entry_id FROM public.pet_history_page(h,pet,row31,'log',true) LIMIT 1)<>top_id
    THEN RAISE EXCEPTION '上一页定位错误'; END IF;
  LOOP
    amount:=0;
    FOR page_row IN SELECT * FROM public.pet_history_page(h,pet,cursor_id,cursor_kind) LIMIT 30 LOOP
      cursor_id:=page_row.entry_id;
      cursor_kind:=page_row.kind;
      IF cursor_id=ANY(seen) THEN RAISE EXCEPTION '跨页重复'; END IF;
      seen:=array_append(seen,cursor_id);
      amount:=amount+1;
    END LOOP;
    EXIT WHEN amount<30;
  END LOOP;
  IF cardinality(seen)<>1096 THEN RAISE EXCEPTION '跨页丢失'; END IF;
  SELECT entry_id INTO cursor_id FROM public.pet_history_page(h,other) OFFSET 29 LIMIT 1;
  IF (SELECT count(*) FROM public.pet_history_page(h,other,cursor_id,'log'))<>31 OR
    EXISTS(SELECT FROM public.pet_history_page(h,pet,cursor_id,'log'))
    THEN RAISE EXCEPTION '同时间或跨档案游标错误'; END IF;
  SELECT count(*) AS n, min(task_date) AS start_day,min(value_number) AS low,max(series_count) AS total
    INTO stats FROM public.pet_trend_points(h,pet);
  IF stats.n<>29 OR stats.start_day<>today-28 OR stats.low<>0 OR stats.total<>29
    THEN RAISE EXCEPTION '近 30 天含失效数据、漏零值或日期越界'; END IF;
  SELECT count(*) AS n,min(task_date) AS start_day,max(series_count) AS total
    INTO stats FROM public.pet_trend_points(h,pet,90);
  IF stats.n>60 OR stats.start_day<>today-89 OR stats.total<>89 THEN RAISE EXCEPTION '90 天区间错误'; END IF;
  SELECT count(*) AS n,min(task_date) AS start_day,max(task_date) AS end_day,min(value_number) AS low,
    max(value_number) AS high,max(series_count) AS total INTO stats FROM public.pet_trend_points(h,pet,0);
  IF stats.n>60 OR stats.low<>-8 OR stats.high<>9999 OR stats.start_day<>today-1094 OR stats.end_day<>today OR stats.total<>1094
    THEN RAISE EXCEPTION '长序列丢失首尾或极值'; END IF;
  BEGIN
    PERFORM public.pet_trend_points(h,pet,12);
    RAISE EXCEPTION '接受意外区间';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  foreign_home:=public.create_household('另外一家');
  outside:=public.create_pet_profile(foreign_home,'{"unit_type":"individual","name":"点点","species":"犬"}');
  BEGIN
    PERFORM public.pet_history_page(h,pet);
    RAISE EXCEPTION '跨家庭读取';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.pet_trend_points(foreign_home,pet);
    RAISE EXCEPTION '跨档案读取趋势';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.pet_trend_points(h,pet);
    RAISE EXCEPTION '跨家庭读取趋势';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS(SELECT FROM public.pet_history_page(foreign_home,outside,top_id,'log')) THEN
    RAISE EXCEPTION '跨家庭游标可用'; END IF;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.pet_history_page(h,pet);
    RAISE EXCEPTION '匿名读取历史';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.pet_trend_points(h,pet);
    RAISE EXCEPTION '匿名读取趋势';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$test$;
ROLLBACK;
