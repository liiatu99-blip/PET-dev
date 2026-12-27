-- 在 001_init.sql 之后执行。不改动已有表、策略、视图和列授权。
BEGIN;

-- 所有环境变更都必须留痕，包括在“编辑档案”里修改所属环境。
-- 初次建档设置的是初始位置，因此只监听 UPDATE。
CREATE FUNCTION pet_private.record_unit_transfer()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.unit_type = 'habitat' THEN
    RAISE EXCEPTION '环境本身不能迁移' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.unit_transfers
    (pet_unit_id, from_habitat_id, to_habitat_id, note, transferred_at)
  VALUES (
    NEW.id, OLD.current_habitat_id, NEW.current_habitat_id,
    nullif(current_setting('paw.transfer_note', true), ''), clock_timestamp()
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION pet_private.record_unit_transfer() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER pet_unit_habitat_history
  AFTER UPDATE OF current_habitat_id ON public.pet_units
  FOR EACH ROW WHEN (OLD.current_habitat_id IS DISTINCT FROM NEW.current_habitat_id)
  EXECUTE FUNCTION pet_private.record_unit_transfer();

-- 使用调用者的 RLS。锁定来源行后校验旧位置，避免两位家庭成员覆盖彼此的迁移。
-- 备注仅在本次函数调用中有效；触发器失败时位置更新在同一事务中回滚。
CREATE FUNCTION public.transfer_pet_unit(
  p_household_id uuid, p_unit_id uuid, p_expected_habitat_id uuid,
  p_to_habitat_id uuid, p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' SET paw.transfer_note = ''
AS $$
DECLARE
  v_previous uuid;
  v_note text := btrim(coalesce(p_note, ''));
BEGIN
  SELECT u.current_habitat_id INTO v_previous
  FROM public.pet_units u
  WHERE u.id = p_unit_id AND u.household_id = p_household_id
    AND u.unit_type IN ('individual','group')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '档案不可用' USING ERRCODE = '42501';
  END IF;
  IF v_previous IS DISTINCT FROM p_expected_habitat_id THEN
    RAISE EXCEPTION '所在环境已变化，请刷新后重试' USING ERRCODE = 'PT409';
  END IF;
  IF v_previous IS NOT DISTINCT FROM p_to_habitat_id OR char_length(v_note) > 500 THEN
    RAISE EXCEPTION '请检查目标环境及迁移备注' USING ERRCODE = '22023';
  END IF;
  IF p_to_habitat_id IS NOT NULL
    AND NOT pet_private.unit_belongs_to(p_to_habitat_id, p_household_id, true) THEN
    RAISE EXCEPTION '目标环境不可用' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('paw.transfer_note', v_note, true);
  UPDATE public.pet_units SET current_habitat_id = p_to_habitat_id
    WHERE id = p_unit_id AND household_id = p_household_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '档案不可用' USING ERRCODE = '42501';
  END IF;
  RETURN p_unit_id;
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_pet_unit(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_pet_unit(uuid, uuid, uuid, uuid, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
