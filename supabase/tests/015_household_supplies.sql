BEGIN;
DO $test$
DECLARE
  owner_id uuid:=gen_random_uuid(); helper uuid:=gen_random_uuid(); outside_id uuid:=gen_random_uuid();
  h uuid; elsewhere uuid; item uuid; other uuid; v uuid; old_v uuid; data jsonb;
  today date:=(statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
BEGIN
  INSERT INTO auth.users(id) VALUES (owner_id),(helper),(outside_id);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  h:=public.create_household('用品验收');
  RESET ROLE;
  INSERT INTO public.household_members(household_id,user_id,role,display_name) VALUES(h,helper,'member','小北');
  SET LOCAL ROLE authenticated;
  item:=public.change_supply(h,'add',p_name=>' 豆腐猫砂 ',p_spec=>'原味 6 L');
  other:=public.change_supply(h,'stock',p_name=>'豆腐猫砂',p_spec=>'原味 10 L',p_price_fen=>3210,p_days=>7);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND need_on=today AND name='豆腐猫砂';
  IF v IS NULL OR NOT EXISTS(SELECT FROM public.household_supplies WHERE id=other AND need_on=today+7
       AND bought_on=today AND bought_by=owner_id AND price_fen=3210) THEN RAISE EXCEPTION '首笔补货不完整'; END IF;
  BEGIN
    PERFORM public.change_supply(h,'add',p_name=>'豆腐猫砂',p_spec=>'原味６ｌ');
    RAISE EXCEPTION '空格和全角规格重复';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM public.change_supply(h,'stock',p_name=>'猫粮',p_price_fen=>-1);
    RAISE EXCEPTION '接受了负价';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.change_supply(h,'buy',item,v,p_days=>366);
    RAISE EXCEPTION '提醒超限';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.household_supplies SET claimed_by=helper WHERE id=item;
    RAISE EXCEPTION '直接改了认领人';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.household_supplies(household_id,name,need_on) VALUES(h,'饲料',today);
    RAISE EXCEPTION '绕过了写入接口';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub',outside_id::text,true);
  elsewhere:=public.create_household('另一户');
  IF EXISTS (SELECT FROM public.household_supplies) OR public.export_pet_data()::text LIKE '%豆腐猫砂%'
    THEN RAISE EXCEPTION '跨户读取'; END IF;
  BEGIN
    PERFORM public.change_supply(h,'claim',item,v);
    RAISE EXCEPTION '跨户认领';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.change_supply(elsewhere,'remove',item,v);
    RAISE EXCEPTION '跨户删除';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM FROM public.household_supplies;
    RAISE EXCEPTION '匿名读用品';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.change_supply(h,'remove',item,v);
    RAISE EXCEPTION '匿名操作';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',helper::text,true);
  PERFORM public.change_supply(h,'claim',item,v);
  old_v:=v;
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND claimed_by=helper;
  IF v IS NULL OR v=old_v OR public.export_pet_data()->'supplies'<>'[]'::jsonb
    THEN RAISE EXCEPTION '成员认领或导出错误'; END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  BEGIN
    PERFORM public.change_supply(h,'edit',item,old_v,'旧草稿','旧规格');
    RAISE EXCEPTION '旧版覆盖';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.change_supply(h,'buy',item,v,p_price_fen=>1299);
    RAISE EXCEPTION '代替认领人完成';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',helper::text,true);
  PERFORM public.change_supply(h,'release',item,v);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND claimed_by IS NULL;
  PERFORM public.change_supply(h,'buy',item,v,p_price_fen=>1299,p_days=>14);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND claimed_by IS NULL AND bought_by=helper
    AND price_fen=1299 AND need_on=today+14 AND bought_on=today;
  IF v IS NULL THEN RAISE EXCEPTION '购买与按北京时间提醒不一致'; END IF;
  BEGIN
    PERFORM public.change_supply(h,'buy',item,v);
    RAISE EXCEPTION '同一轮被记了两次';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM public.change_supply(h,'request',item,v);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND need_on=today AND price_fen=1299;
  PERFORM public.change_supply(h,'remind',item,v,p_days=>2);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND need_on=today+2 AND remind_days=14;
  PERFORM public.change_supply(h,'remind',item,v);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND need_on IS NULL;
  PERFORM public.change_supply(h,'edit',item,v,'豆腐猫砂','原味 6L × 2',2598);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND price_fen=2598;
  PERFORM public.change_supply(h,'request',item,v);
  SELECT revision INTO v FROM public.household_supplies WHERE id=item;
  PERFORM public.change_supply(h,'claim',item,v);
  SELECT revision INTO old_v FROM public.household_supplies WHERE id=item;

  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  data:=public.export_pet_data()->'supplies';
  IF jsonb_array_length(data)<>2 OR data::text NOT LIKE '%豆腐猫砂%' OR data::text ~ 'claimed_by|bought_by|revision'
     OR data::text LIKE '%'||helper::text||'%' THEN RAISE EXCEPTION '导出越界或缺失'; END IF;
  PERFORM public.change_member(h,helper,'remove');
  SELECT revision INTO v FROM public.household_supplies WHERE id=item AND claimed_by IS NULL
    AND bought_by IS NULL AND price_fen=2598 AND need_on=today;
  IF v IS NULL OR v=old_v OR EXISTS (SELECT FROM public.care_logs WHERE household_id=h)
    THEN RAISE EXCEPTION '离家后认领未释放或污染照护'; END IF;
  PERFORM set_config('request.jwt.claim.sub',helper::text,true);
  BEGIN
    PERFORM public.change_supply(h,'claim',item,v);
    RAISE EXCEPTION '离家后仍可操作';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM public.change_supply(h,'remove',item,v);
  IF EXISTS(SELECT FROM public.household_supplies WHERE id=item) THEN RAISE EXCEPTION '移除失败'; END IF;
  SET LOCAL ROLE service_role;
  PERFORM public.close_pet_account(owner_id,h,'solo',NULL);
  RESET ROLE;
  IF EXISTS(SELECT FROM public.household_supplies WHERE household_id=h) THEN RAISE EXCEPTION '注销残留用品'; END IF;
END
$test$;
ROLLBACK;
