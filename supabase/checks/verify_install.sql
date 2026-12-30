-- 在 SQL Editor 由数据库所有者运行，只核对，不建立账号、不修改数据、不返回明文邀请码。
BEGIN READ ONLY;
DO $verify$
DECLARE
  task regprocedure;
BEGIN
  IF to_regclass('auth.users') IS NULL OR to_regclass('auth.sessions') IS NULL OR
    to_regprocedure('public.claim_pet_reminders()') IS NULL THEN
    RAISE EXCEPTION '请检查 Supabase Auth 和截至 011 的基础迁移';
  END IF;
  IF to_regclass('pet_private.form_receipts') IS NULL OR
     to_regprocedure('public.create_pet_once(uuid,uuid,jsonb,numeric,text)') IS NULL OR
     to_regprocedure('public.create_care_templates(uuid,uuid,uuid,jsonb,boolean)') IS NULL OR
     NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='public.pet_units'::regclass
       AND attname='revision' AND attnotnull AND NOT attisdropped) OR
     NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.pet_units'::regclass
       AND tgname='refresh_pet_revision' AND tgenabled<>'D') THEN
    RAISE EXCEPTION '缺少或未完整应用 012_form_safety.sql';
  END IF;
  IF to_regprocedure('pet_private.is_family_invite(text)') IS NULL THEN
    RAISE EXCEPTION '缺少 013_care_integrity.sql';
  END IF;
  IF to_regprocedure('public.pet_history_page(uuid,uuid,uuid,text,boolean,boolean)') IS NULL OR
     to_regprocedure('public.pet_trend_points(uuid,uuid,integer)') IS NULL THEN
    RAISE EXCEPTION '缺少 014_history_pages.sql';
  END IF;
  IF to_regclass('public.household_supplies') IS NULL OR
     to_regprocedure('public.change_supply(uuid,text,uuid,uuid,text,text,integer,integer)') IS NULL OR
     to_regprocedure('pet_private.change_supply(uuid,text,uuid,uuid,text,text,integer,integer)') IS NULL THEN
    RAISE EXCEPTION '缺少 015_household_supplies.sql';
  END IF;
  IF to_regclass('public.care_claims') IS NULL OR
     to_regprocedure('public.change_care_claim(uuid,uuid,uuid,date,text,uuid)') IS NULL OR
     to_regprocedure('pet_private.change_care_claim(uuid,uuid,uuid,date,text,uuid)') IS NULL OR
     to_regprocedure('pet_private.care_claim_deadline(timestamptz)') IS NULL THEN
    RAISE EXCEPTION '缺少 016_care_claims.sql';
  END IF;
  task := to_regprocedure('public.handover_today(uuid,uuid)');
  IF task IS NULL THEN RAISE EXCEPTION '缺少 017_handover_today.sql'; END IF;
  IF has_function_privilege('anon',task,'EXECUTE') OR has_function_privilege('service_role',task,'EXECUTE') OR
     NOT has_function_privilege('authenticated',task,'EXECUTE') OR
     (SELECT prosecdef OR provolatile<>'s' FROM pg_proc WHERE oid=task) THEN
    RAISE EXCEPTION '请检查今日交接的只读函数及执行权限';
  END IF;
  IF NOT has_table_privilege('authenticated','public.care_claims','SELECT') OR
     has_table_privilege('authenticated','public.care_claims','INSERT,UPDATE,DELETE,TRUNCATE') OR
     has_table_privilege('anon','public.care_claims','SELECT,INSERT,UPDATE,DELETE') OR
     NOT EXISTS(SELECT FROM pg_policy WHERE polrelid='public.care_claims'::regclass AND polname='care_claims_read') OR
     NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.care_logs'::regclass
       AND tgname='clear_recorded_claim' AND tgenabled IN ('O','A')) OR
     NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.care_templates'::regclass
       AND tgname='clear_changed_claim' AND tgenabled IN ('O','A'))
    THEN RAISE EXCEPTION '请检查照护接手的权限和清理触发器'; END IF;
  FOREACH task IN ARRAY ARRAY['public.change_care_claim(uuid,uuid,uuid,date,text,uuid)'::regprocedure,
      'pet_private.change_care_claim(uuid,uuid,uuid,date,text,uuid)'::regprocedure] LOOP
    IF has_function_privilege('anon',task,'EXECUTE') OR has_function_privilege('service_role',task,'EXECUTE') OR
      NOT has_function_privilege('authenticated',task,'EXECUTE') OR
      (SELECT prosecdef<>(pronamespace='pet_private'::regnamespace) FROM pg_proc WHERE oid=task)
      THEN RAISE EXCEPTION '请检查照护接手函数的执行权限'; END IF;
  END LOOP;
  IF NOT has_table_privilege('authenticated','public.household_supplies','SELECT') OR
     has_table_privilege('authenticated','public.household_supplies','INSERT,UPDATE,DELETE,TRUNCATE') OR
     has_table_privilege('anon','public.household_supplies','SELECT,INSERT,UPDATE,DELETE') OR
     NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.household_supplies'::regclass
       AND tgname='refresh_supply_revision' AND tgenabled<>'D') OR
     NOT EXISTS (SELECT FROM pg_policy WHERE polrelid='public.household_supplies'::regclass AND polname='supplies_read')
    THEN RAISE EXCEPTION '请检查补货单的读取权限和版本触发器'; END IF;
  FOREACH task IN ARRAY ARRAY['public.change_supply(uuid,text,uuid,uuid,text,text,integer,integer)'::regprocedure,
      'pet_private.change_supply(uuid,text,uuid,uuid,text,text,integer,integer)'::regprocedure] LOOP
    IF has_function_privilege('anon',task,'EXECUTE') OR NOT has_function_privilege('authenticated',task,'EXECUTE') OR
      (SELECT prosecdef<>(pronamespace='pet_private'::regnamespace) FROM pg_proc WHERE oid=task)
      THEN RAISE EXCEPTION '请检查补货函数的执行权限'; END IF;
  END LOOP;
  IF EXISTS (SELECT FROM pg_class c WHERE c.oid IN ('public.pet_units'::regclass,'public.household_supplies'::regclass,
      'public.care_logs'::regclass,'public.unit_transfers'::regclass,'public.care_templates'::regclass,'public.care_claims'::regclass,
      'public.households'::regclass,'public.household_members'::regclass,'pet_private.form_receipts'::regclass)
    AND NOT c.relrowsecurity) THEN RAISE EXCEPTION '家庭表 RLS 未全部启用'; END IF;
  FOREACH task IN ARRAY ARRAY['public.pet_history_page(uuid,uuid,uuid,text,boolean,boolean)'::regprocedure,
      'public.pet_trend_points(uuid,uuid,integer)'::regprocedure] LOOP
    IF has_function_privilege('anon',task,'EXECUTE') OR NOT has_function_privilege('authenticated',task,'EXECUTE') OR
      (SELECT prosecdef FROM pg_proc WHERE oid=task) THEN RAISE EXCEPTION '请检查历史读取函数的执行权限'; END IF;
  END LOOP;
  FOREACH task IN ARRAY ARRAY['public.handover_session(text,text,text,uuid,uuid,date,text)'::regprocedure,
      'public.claim_pet_reminders()'::regprocedure] LOOP
    IF has_function_privilege('anon',task,'EXECUTE') OR has_function_privilege('authenticated',task,'EXECUTE') OR
       NOT has_function_privilege('service_role',task,'EXECUTE') THEN RAISE EXCEPTION '请检查托管和系统提醒的执行权限'; END IF;
  END LOOP;
END
$verify$;
SELECT 'PET 017' AS installed,
  count(*) FILTER (WHERE pet_private.is_family_invite(source_channel)) AS possible_legacy_invite_channels
FROM public.households;
COMMIT;
