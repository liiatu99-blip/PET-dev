import { Client } from "pg";

export function assertLocal(url: string) {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error("测试只能连接本机服务。");
  }
}

export function localDatabase() {
  const host = process.env.PGHOST;
  if (!host || (!host.startsWith("/") && !["127.0.0.1", "localhost", "::1"].includes(host))) {
    throw new Error("请用 PGHOST 指定隔离测试库的本机地址或套接字目录。");
  }
  return new Client({ host });
}

export async function cleanupFamilies(db: Client, source: string, emails: string[]) {
  if (!source.startsWith("e2e-") || !emails.every((email) => /^pet-m2-[a-f0-9-]+@example\.com$/.test(email))) {
    throw new Error("仅清理当前测试创建的家庭和账号。");
  }
  await db.query("BEGIN");
  try {
    const { rows } = await db.query<{ id: string }>(
      `SELECT h.id FROM public.households h JOIN public.household_members m ON h.id=m.household_id
        JOIN auth.users u ON u.id=m.user_id WHERE h.source_channel=$1 AND u.email=ANY($2::text[])`,
      [source, emails],
    );
    const ids = rows.map((home) => home.id);
    // 旧缸快照和迁移记录的外键必须先于环境释放。
    await db.query("DELETE FROM public.care_logs WHERE household_id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM public.pet_units WHERE household_id=ANY($1::uuid[]) AND unit_type<>'habitat'", [ids]);
    await db.query("DELETE FROM public.households WHERE id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM auth.users WHERE email=ANY($1::text[])", [emails]);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}
