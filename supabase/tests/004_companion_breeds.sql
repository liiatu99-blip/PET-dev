BEGIN;
DO $test$
DECLARE
  u uuid := gen_random_uuid();
  h uuid;
  target uuid;
  item record;
  card jsonb;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', u::text, true);
  h := public.create_household('小伙伴测试');
  FOR item IN SELECT * FROM (VALUES
    ('兔子','荷兰垂耳兔'), ('小宠','金丝熊'), ('鸟类','虎皮鹦鹉'), ('水族','孔雀鱼'),
    ('爬宠','豹纹守宫'), ('两栖','墨西哥钝口螈'), ('虫宠','独角仙'), ('其他','迷你猪'),
    ('自填物种','自填种类')
  ) AS entries(species, breed) LOOP
    INSERT INTO public.pet_units(household_id, unit_type, name, species, breed, private_medical_notes)
      VALUES (h, 'group', '新成员', item.species, item.breed, '私密备注') RETURNING id INTO target;
    IF NOT EXISTS (SELECT 1 FROM public.pet_units WHERE id = target AND breed = item.breed) THEN
      RAISE EXCEPTION '未保存种类 %', item.breed;
    END IF;
  END LOOP;
  BEGIN
    UPDATE public.pet_units SET species = '水族' WHERE id = target;
    RAISE EXCEPTION '切换物种不应带入旧品种';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.pet_units SET species = '水族', breed = '樱花虾' WHERE id = target;
  BEGIN
    UPDATE public.pet_units SET breed = E'一\n二' WHERE id = target;
    RAISE EXCEPTION '不应接受多行品种';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.pet_units(household_id, unit_type, name, species, breed)
      VALUES (h, 'habitat', '小缸', '水族', '樱花虾');
    RAISE EXCEPTION '环境不应接受种类';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  PERFORM public.create_household('隔壁家');
  IF EXISTS (SELECT 1 FROM public.pet_units WHERE id = target) THEN
    RAISE EXCEPTION '跨家庭读取了种类';
  END IF;
  UPDATE public.pet_units SET breed = '水晶虾' WHERE id = target;
  IF FOUND THEN RAISE EXCEPTION '跨家庭修改了种类'; END IF;

  IF EXISTS (SELECT FROM public.public_pet_cards WHERE id = target) THEN RAISE EXCEPTION '家庭间名片泄漏'; END IF;
  PERFORM set_config('request.jwt.claim.sub', u::text, true);
  SELECT to_jsonb(c) INTO card FROM public.public_pet_cards c WHERE c.id = target;
  IF card IS NULL OR card - ARRAY['id','household_id','unit_type','name','species','avatar_url','public_bio']
    <> '{}'::jsonb OR card::text LIKE '%樱花虾%' OR card::text LIKE '%私密备注%' THEN
    RAISE EXCEPTION '公开名片越过七列白名单';
  END IF;
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  IF EXISTS (SELECT FROM public.public_pet_cards) THEN RAISE EXCEPTION '匿名名片泄漏'; END IF;
END;
$test$;
ROLLBACK;
