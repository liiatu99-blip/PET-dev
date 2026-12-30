import { readFile } from "node:fs/promises";
import { migrationFiles } from "../scripts/migrations";
import { concurrentCareClaims, concurrentHandovers, concurrentHandoverToday, concurrentHouseholds } from "./concurrency";
import { localDatabase } from "./local-db";

async function run() {
  const db = localDatabase();
  await db.connect();
  try {
    const { tests } = await migrationFiles();
    await db.query(await readFile("supabase/checks/verify_install.sql", "utf8"));
    console.log("通过 安装与权限只读核对");
    for (const file of tests) {
      await db.query(await readFile(`supabase/tests/${file}`, "utf8"));
      console.log("通过", file);
    }
  } finally {
    await db.end();
  }
  await concurrentHouseholds();
  await concurrentHandovers();
  await concurrentCareClaims();
  await concurrentHandoverToday();
}

run().catch((e) => { console.error(e.message); process.exitCode = 1; });
