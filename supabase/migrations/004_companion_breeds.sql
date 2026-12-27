-- 003 已创建家庭档案的 breed 列。个体和群体均可填种类，自定义物种也适用。
-- 不改旧记录，不增加对公开名片、业务表或函数的读取授权。
BEGIN;

ALTER TABLE public.pet_units
  DROP CONSTRAINT pet_units_breed_check,
  ADD CONSTRAINT pet_units_breed_check CHECK (
    breed IS NULL OR (
      unit_type IN ('individual', 'group')
      AND char_length(species) BETWEEN 1 AND 40
      AND species = btrim(species) AND species !~ '[[:cntrl:]]'
      AND char_length(breed) BETWEEN 1 AND 40
      AND breed = btrim(breed) AND breed !~ '[[:cntrl:]]'
    )
  );

-- 防止旧客户端只改物种，却把新档案仍归为原来的品种。
CREATE FUNCTION pet_private.check_breed_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.species IS DISTINCT FROM OLD.species AND NEW.breed IS NOT NULL
      AND NEW.breed IS NOT DISTINCT FROM OLD.breed THEN
    RAISE EXCEPTION '切换物种时请清空或重新选择品种。' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION pet_private.check_breed_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_breed_change BEFORE UPDATE OF species ON public.pet_units
FOR EACH ROW EXECUTE FUNCTION pet_private.check_breed_change();

NOTIFY pgrst, 'reload schema';
COMMIT;
