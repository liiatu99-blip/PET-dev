import { readFile } from "node:fs/promises";
import { migrationFiles } from "./migrations";

async function plan() {
  const { migrations } = await migrationFiles();
  const args = process.argv.slice(2);
  const after = args.filter((arg) => arg.startsWith("--after="));
  const last = after[0]?.slice(8) ?? "000";
  if (!/^\d{3}$/.test(last) || Number(last) > migrations.length || after.length > 1 ||
      args.some((arg) => arg !== "--sql" && !arg.startsWith("--after="))) {
    throw new Error("请用 --after=NNN 指定已完整执行的最后一个编号。空库用 000。");
  }
  const sql = args.includes("--sql");
  if (sql && !after.length) throw new Error("生成 SQL 时必须明确指定 --after=NNN。");
  const pending = migrations.slice(Number(last));
  if (!sql) console.log("待执行 " + pending.length + " 个迁移。只列文件，不连接数据库。");
  for (const name of pending) {
    const path = "supabase/migrations/" + name;
    if (sql) console.log("-- " + path + "\n" + await readFile(path, "utf8"));
    else console.log(path);
  }
  const check = "supabase/checks/verify_install.sql";
  console.log(sql ? await readFile(check, "utf8") : "最后执行只读核对 " + check);
}

plan().catch((error) => { console.error(error.message); process.exitCode = 1; });
