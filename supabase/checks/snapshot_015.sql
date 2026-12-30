-- v0.6.1 → v0.7.0 停写期间，数据库所有者在迁移前后各执行一次。
-- 固定 015 的 14 张业务及私有表，只输出非空表的行数和整表摘要。
-- 先对单行取摘要再排序，不拼接整表的照片、病历或凭据。空表变为非空也会产生差异。
BEGIN READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle = 'ISO, YMD';
SET LOCAL bytea_output = 'hex';
WITH source_rows AS (
  SELECT 'public.households' AS relation, to_jsonb(t) AS payload FROM public.households t
  UNION ALL SELECT 'public.household_members', to_jsonb(t) FROM public.household_members t
  UNION ALL SELECT 'public.pet_units', to_jsonb(t) FROM public.pet_units t
  UNION ALL SELECT 'public.unit_transfers', to_jsonb(t) FROM public.unit_transfers t
  UNION ALL SELECT 'public.care_templates', to_jsonb(t) FROM public.care_templates t
  UNION ALL SELECT 'public.handover_grants', to_jsonb(t) FROM public.handover_grants t
  UNION ALL SELECT 'public.care_logs', to_jsonb(t) FROM public.care_logs t
  UNION ALL SELECT 'public.walk_events', to_jsonb(t) FROM public.walk_events t
  UNION ALL SELECT 'public.walk_participants', to_jsonb(t) FROM public.walk_participants t
  UNION ALL SELECT 'public.pet_friendships', to_jsonb(t) FROM public.pet_friendships t
  UNION ALL SELECT 'public.household_supplies', to_jsonb(t) FROM public.household_supplies t
  UNION ALL SELECT 'pet_private.family_invites', to_jsonb(t) FROM pet_private.family_invites t
  UNION ALL SELECT 'pet_private.reminder_devices', to_jsonb(t) FROM pet_private.reminder_devices t
  UNION ALL SELECT 'pet_private.form_receipts', to_jsonb(t) FROM pet_private.form_receipts t
), row_hashes AS (
  SELECT relation, encode(sha256(convert_to(payload::text, 'UTF8')), 'hex') AS digest
  FROM source_rows
)
SELECT relation, count(*) AS row_count,
       encode(sha256(convert_to(string_agg(digest, '' ORDER BY digest COLLATE "C"), 'UTF8')), 'hex') AS sha256
FROM row_hashes
GROUP BY relation
ORDER BY relation COLLATE "C";
COMMIT;
