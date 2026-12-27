-- 设备凭据只保存在非公开架构。退出家庭自动清理，退出登录不再投递。
BEGIN;
CREATE TABLE pet_private.reminder_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL,
  user_id uuid NOT NULL,
  session_id uuid UNIQUE NOT NULL,
  endpoint text UNIQUE NOT NULL CHECK (char_length(endpoint) BETWEEN 12 AND 2048),
  p256dh text NOT NULL,
  auth_secret text NOT NULL,
  quiet_start time NOT NULL,
  quiet_end time NOT NULL CHECK (quiet_end <> quiet_start),
  last_slot timestamp,
  next_try timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  FOREIGN KEY (household_id,user_id) REFERENCES public.household_members(household_id,user_id) ON DELETE CASCADE
);
ALTER TABLE pet_private.reminder_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pet_private.reminder_devices FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX reminder_devices_home ON pet_private.reminder_devices(household_id,user_id);

-- 账号、会话与家庭均由服务端重新验证。状态查询不返回推送凭据。
CREATE FUNCTION public.pet_reminder_device(p_user uuid,p_session uuid,p_home uuid,p_action text,
  p_endpoint text DEFAULT NULL,p_p256dh text DEFAULT NULL,p_auth text DEFAULT NULL,
  p_start time DEFAULT NULL,p_end time DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM auth.sessions WHERE id=p_session AND user_id=p_user AND (not_after IS NULL OR not_after>now()))
    OR NOT EXISTS (SELECT FROM public.household_members WHERE household_id=p_home AND user_id=p_user)
  THEN RAISE insufficient_privilege; END IF;
  IF p_action='off' THEN
    DELETE FROM pet_private.reminder_devices WHERE session_id=p_session AND user_id=p_user AND household_id=p_home;
  ELSIF p_action='on' THEN
    IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR p_auth IS NULL OR p_p256dh IS NULL OR
      p_start IS NULL OR p_end IS NULL OR p_start=p_end OR greatest(p_start,p_end)>=time '24:00'
    THEN RAISE invalid_parameter_value; END IF;
    -- 同一台手机更换账号后，不沿用其他会话的推送。
    DELETE FROM pet_private.reminder_devices WHERE endpoint=p_endpoint AND session_id<>p_session;
    INSERT INTO pet_private.reminder_devices(household_id,user_id,session_id,endpoint,p256dh,auth_secret,quiet_start,quiet_end)
      VALUES(p_home,p_user,p_session,p_endpoint,p_p256dh,p_auth,p_start,p_end)
    ON CONFLICT(session_id) DO UPDATE SET endpoint=p_endpoint,p256dh=p_p256dh,auth_secret=p_auth,
      quiet_start=p_start,quiet_end=p_end;
  ELSIF p_action IS DISTINCT FROM 'status' THEN RAISE invalid_parameter_value; END IF;
  SELECT jsonb_build_object('active',true,'start',to_char(quiet_start,'HH24:MI'),'end',to_char(quiet_end,'HH24:MI'))
    INTO result FROM pet_private.reminder_devices WHERE session_id=p_session AND user_id=p_user AND household_id=p_home;
  RETURN coalesce(result,'{"active":false}'::jsonb);
END
$$;

-- 仅领取五分钟内未完成的定时任务，同一设备同一时刻合并。短租约允许进程意外中断后重试。
CREATE FUNCTION public.claim_pet_reminders()
RETURNS TABLE(device uuid,endpoint text,p256dh text,auth_secret text,slot timestamp)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  local_now timestamp := now() AT TIME ZONE 'Asia/Shanghai';
BEGIN
  DELETE FROM pet_private.reminder_devices d WHERE NOT EXISTS (
    SELECT FROM auth.sessions s WHERE s.id=d.session_id AND s.user_id=d.user_id
      AND (s.not_after IS NULL OR s.not_after>now())
  );
  RETURN QUERY
    WITH due AS (
      SELECT d.id, pick.due_at
      FROM pet_private.reminder_devices d
      CROSS JOIN LATERAL (
        SELECT local_now::date + t.planned_time AS due_at FROM public.care_templates t
        WHERE t.household_id=d.household_id AND t.pet_unit_id IS NOT NULL AND t.is_active
          AND (coalesce(t.schedule_cron,'daily')='daily' OR
            (t.schedule_cron='weekly' AND t.weekday=extract(isodow FROM local_now)))
          AND local_now::date+t.planned_time>local_now-interval '5 minutes'
          AND local_now::date+t.planned_time<=local_now
          AND CASE WHEN d.quiet_start<d.quiet_end THEN t.planned_time<d.quiet_start OR t.planned_time>=d.quiet_end
            ELSE t.planned_time>=d.quiet_end AND t.planned_time<d.quiet_start END
          AND NOT EXISTS (SELECT FROM public.care_logs l WHERE l.template_id=t.id
            AND l.task_date=local_now::date AND l.voided_at IS NULL)
        ORDER BY t.planned_time DESC LIMIT 1
      ) pick
      WHERE CASE WHEN d.quiet_start<d.quiet_end THEN local_now::time<d.quiet_start OR local_now::time>=d.quiet_end
              ELSE local_now::time>=d.quiet_end AND local_now::time<d.quiet_start END
        AND (d.last_slot IS NULL OR d.last_slot<pick.due_at OR
          (d.last_slot=pick.due_at AND d.attempts<3 AND d.next_try<=now()))
      ORDER BY d.id LIMIT 100 FOR UPDATE OF d SKIP LOCKED
    )
    UPDATE pet_private.reminder_devices d SET last_slot=due.due_at,
      attempts=CASE WHEN d.last_slot=due.due_at THEN d.attempts+1 ELSE 1 END,
      next_try=now()+interval '45 seconds'
    FROM due WHERE due.id=d.id
    RETURNING d.id,d.endpoint,d.p256dh,d.auth_secret,d.last_slot;
END
$$;

-- 仅确认本次领取的时刻。失效端点删除，临时失败等待租约结束，最多尝试三次。
CREATE FUNCTION public.finish_pet_reminder(p_device uuid,p_slot timestamp,p_gone boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF p_gone THEN
    DELETE FROM pet_private.reminder_devices WHERE id=p_device AND last_slot=p_slot;
  ELSE
    UPDATE pet_private.reminder_devices SET next_try=NULL WHERE id=p_device AND last_slot=p_slot;
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.pet_reminder_device,public.claim_pet_reminders,public.finish_pet_reminder
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pet_reminder_device,public.claim_pet_reminders,public.finish_pet_reminder TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
