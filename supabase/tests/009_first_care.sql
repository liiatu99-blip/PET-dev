BEGIN;
DO $test$
DECLARE
  who uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); h uuid; pet uuid;
  tasks jsonb:='[{"title":"换水","field_type":"number","unit_label":"升","schedule_cron":"weekly","weekday":6,"planned_time":"09:30"},
                 {"title":"喂食","field_type":"boolean","schedule_cron":"daily","planned_time":"18:00"}]';
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',who::text,true);
  h:=public.create_household('第一份档案');
  BEGIN
    PERFORM public.start_first_pet(h,'group','水族','灯鱼群',tasks||'[{"title":"错误的模板"}]'::jsonb);
    RAISE EXCEPTION '错误模板通过';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF EXISTS(SELECT FROM public.pet_units WHERE household_id=h) OR EXISTS(SELECT FROM public.care_templates WHERE household_id=h)
    THEN RAISE EXCEPTION '首档和任务没有一起回滚'; END IF;
  PERFORM set_config('request.jwt.claim.sub',stranger::text,true);
  BEGIN
    PERFORM public.start_first_pet(h,'group','水族','灯鱼群',tasks);
    RAISE EXCEPTION '跨户建档';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',who::text,true);
  pet:=public.start_first_pet(h,'group','水族','灯鱼群',tasks);
  IF (SELECT count(*) FROM public.care_templates WHERE pet_unit_id=pet AND household_id=h)<>2
     OR NOT EXISTS(SELECT FROM public.care_templates WHERE pet_unit_id=pet AND weekday=6 AND planned_time='09:30')
  THEN RAISE EXCEPTION '推荐模板没有保存'; END IF;
  BEGIN
    PERFORM public.start_first_pet(h,'group','水族','灯鱼群',tasks);
    RAISE EXCEPTION '重复建档';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.start_first_pet(h,'group','水族','灯鱼群',tasks);
    RAISE EXCEPTION '匿名建档';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$test$;
ROLLBACK;
