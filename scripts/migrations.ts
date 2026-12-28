import { readdir } from "node:fs/promises";

async function sqlFiles(directory: string) {
  const files = (await readdir(directory)).filter((name) => !name.startsWith(".") && name.endsWith(".sql")).sort();
  for (const [index, name] of files.entries()) {
    const number = String(index + 1).padStart(3, "0");
    if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(name) || !name.startsWith(number + "_")) {
      throw new Error(directory + " 需要连续且唯一的编号，预期 " + number + "，实际为 " + name);
    }
  }
  return files;
}

// 计划和测试从同一目录顺序派生。测试名可以不同，编号必须一一对应。
export async function migrationFiles() {
  const [migrations, tests] = await Promise.all([sqlFiles("supabase/migrations"), sqlFiles("supabase/tests")]);
  if (!migrations.length || migrations.length !== tests.length) throw new Error("数据库迁移与测试编号不匹配。");
  return { migrations, tests };
}
