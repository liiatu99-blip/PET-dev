-- 以迁移角色在本地隔离库运行。故障触发器和样例均不提交。
BEGIN;
CREATE FUNCTION pg_temp.reject_test_move() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '测试写入失败' USING ERRCODE = 'PT500';
END;
$$;
CREATE TRIGGER reject_test_move BEFORE INSERT ON public.unit_transfers FOR EACH ROW
  WHEN (NEW.note = '故障回滚测试') EXECUTE FUNCTION pg_temp.reject_test_move();

DO $test$
DECLARE
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  home uuid;
  other_home uuid;
  original uuid;
  target uuid;
  foreign_tank uuid;
  fish uuid;
  card jsonb;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  other_home := public.create_household('另一家');
  INSERT INTO public.pet_units(household_id, unit_type, name, species)
    VALUES (other_home,'habitat','他人鱼缸','水族') RETURNING id INTO foreign_tank;
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  home := public.create_household('水族家庭');
  INSERT INTO public.pet_units(household_id, unit_type, name, species)
    VALUES (home,'habitat','旧鱼缸','水族') RETURNING id INTO original;
  INSERT INTO public.pet_units(household_id, unit_type, name, species)
    VALUES (home,'habitat','新鱼缸','水族') RETURNING id INTO target;
  INSERT INTO public.pet_units(household_id, unit_type, name, species, current_habitat_id, private_medical_notes)
    VALUES (home,'group','灯鱼群','水族',original,'私密病历') RETURNING id INTO fish;
  RESET ROLE;
  INSERT INTO public.care_logs(household_id,pet_unit_id,habitat_snapshot_id,executor_name,executor_user_id,value_number)
    VALUES (home,fish,original,'户主',a,0);
  SET LOCAL ROLE authenticated;

  BEGIN
    PERFORM public.transfer_pet_unit(home,fish,original,foreign_tank);
    RAISE EXCEPTION '不应迁入别人的环境';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.transfer_pet_unit(home,fish,original,fish);
    RAISE EXCEPTION '目标必须为环境';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.transfer_pet_unit(home,original,NULL,target);
    RAISE EXCEPTION '不能迁移环境本身';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.transfer_pet_unit(home,fish,original,original);
    RAISE EXCEPTION '不能原地迁移';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.transfer_pet_unit(home,fish,original,target,'故障回滚测试');
    RAISE EXCEPTION '模拟的迁移写入应失败';
  EXCEPTION WHEN SQLSTATE 'PT500' THEN NULL; END;
  IF (SELECT current_habitat_id FROM public.pet_units WHERE id=fish) IS DISTINCT FROM original
     OR EXISTS (SELECT FROM public.unit_transfers WHERE pet_unit_id=fish)
  THEN RAISE EXCEPTION '失败后未完整回滚'; END IF;

  PERFORM public.transfer_pet_unit(home,fish,original,target,'  换大缸  ');
  BEGIN
    PERFORM public.transfer_pet_unit(home,fish,original,NULL);
    RAISE EXCEPTION '过期表单不应覆盖最新位置';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF (SELECT current_habitat_id FROM public.pet_units WHERE id=fish) IS DISTINCT FROM target
     OR (SELECT count(*) FROM public.unit_transfers WHERE pet_unit_id=fish) <> 1
     OR NOT EXISTS (SELECT FROM public.unit_transfers WHERE pet_unit_id=fish
       AND from_habitat_id=original AND to_habitat_id=target AND note='换大缸')
     OR NOT EXISTS (SELECT FROM public.care_logs WHERE pet_unit_id=fish AND habitat_snapshot_id=original)
  THEN RAISE EXCEPTION '迁移记录或历史快照不正确'; END IF;
  UPDATE public.pet_units SET current_habitat_id=target WHERE id=fish;
  UPDATE public.pet_units SET current_habitat_id=NULL WHERE id=fish;
  IF (SELECT count(*) FROM public.unit_transfers WHERE pet_unit_id=fish) <> 2
     OR NOT EXISTS (SELECT FROM public.unit_transfers WHERE pet_unit_id=fish
       AND from_habitat_id=target AND to_habitat_id IS NULL AND note IS NULL)
  THEN RAISE EXCEPTION '直接编辑未正确留痕或串用了上次的备注'; END IF;

  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  BEGIN
    PERFORM public.transfer_pet_unit(home,fish,NULL,target);
    RAISE EXCEPTION '不能迁移其他家庭的对象';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS (SELECT FROM public.unit_transfers WHERE pet_unit_id=fish)
     OR EXISTS (SELECT FROM public.care_logs WHERE pet_unit_id=fish)
  THEN RAISE EXCEPTION '跨家庭历史泄漏'; END IF;
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  SELECT to_jsonb(c) INTO card FROM public.public_pet_cards AS c WHERE c.id=fish;
  IF card IS NULL OR card ? 'private_medical_notes' OR card::text LIKE '%私密病历%'
    OR (SELECT count(*) FROM jsonb_object_keys(card)) <> 7
  THEN RAISE EXCEPTION '名片存在医疗信息泄漏'; END IF;
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  IF EXISTS (SELECT FROM public.public_pet_cards WHERE id=fish) THEN RAISE EXCEPTION '匿名名片泄漏'; END IF;
  BEGIN
    PERFORM public.transfer_pet_unit(home,fish,NULL,target);
    RAISE EXCEPTION '匿名用户不能换缸';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
END
$test$;
ROLLBACK;
