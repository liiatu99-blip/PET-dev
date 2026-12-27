-- 家庭档案的可选猫狗品种，独立于物种、照片和七列公开名片。
BEGIN;

ALTER TABLE public.pet_units
  ADD COLUMN breed text,
  ADD CONSTRAINT pet_units_breed_check CHECK (
    breed IS NULL OR (
      unit_type IN ('individual', 'group')
      AND species IN ('犬', '猫')
      AND char_length(btrim(breed)) BETWEEN 1 AND 40
      AND breed = btrim(breed)
      AND breed !~ '[[:cntrl:]]'
    )
  );

-- 已有家庭成员的 RLS 和 SELECT、INSERT 授权不变，只补充这一列的更新权限。
GRANT UPDATE (breed) ON public.pet_units TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;
