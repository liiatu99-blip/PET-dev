BEGIN;
DO $test$
DECLARE
  u uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  home uuid;
  unit_id uuid;
  card jsonb;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', u::text, true);
  home := public.create_household('品种测试');
  INSERT INTO public.pet_units(household_id, unit_type, name, species)
    VALUES (home, 'individual', '团子', '猫') RETURNING id INTO unit_id;
  IF NOT EXISTS (SELECT 1 FROM public.pet_units WHERE id = unit_id AND breed IS NULL) THEN
    RAISE EXCEPTION '旧建档流程不应要求品种';
  END IF;
  UPDATE public.pet_units SET breed = '布偶猫' WHERE id = unit_id;
  IF NOT EXISTS (SELECT 1 FROM public.pet_units WHERE id = unit_id AND breed = '布偶猫') THEN
    RAISE EXCEPTION '家庭内未能编辑品种';
  END IF;
  BEGIN
    UPDATE public.pet_units SET species = '水族' WHERE id = unit_id;
    RAISE EXCEPTION '非猫狗物种保留了品种';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.pet_units SET breed = repeat('猫', 41) WHERE id = unit_id;
    RAISE EXCEPTION '品种长度未限制';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.pet_units(household_id, unit_type, name, species, breed)
      VALUES (home, 'habitat', '小屋', '犬', '柴犬');
    RAISE EXCEPTION '环境不应接受品种';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', other::text, true);
  PERFORM public.create_household('另一家');
  IF EXISTS (SELECT breed FROM public.pet_units WHERE id = unit_id) THEN
    RAISE EXCEPTION '跨家庭读取了品种';
  END IF;
  UPDATE public.pet_units SET breed = '其他' WHERE id = unit_id;
  IF FOUND THEN RAISE EXCEPTION '跨家庭更新了品种'; END IF;

  IF EXISTS (SELECT FROM public.public_pet_cards WHERE id = unit_id) THEN RAISE EXCEPTION '家庭间名片泄漏'; END IF;
  PERFORM set_config('request.jwt.claim.sub', u::text, true);
  SELECT to_jsonb(c) INTO card FROM public.public_pet_cards c WHERE c.id = unit_id;
  IF card IS NULL OR card ? 'breed' OR card ? 'private_medical_notes'
      OR card::text LIKE '%布偶猫%' THEN
    RAISE EXCEPTION '家庭字段进入公开名片';
  END IF;
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  IF EXISTS (SELECT FROM public.public_pet_cards) THEN RAISE EXCEPTION '匿名名片泄漏'; END IF;
END;
$test$;
ROLLBACK;
