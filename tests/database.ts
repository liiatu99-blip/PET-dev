import { readFile } from "node:fs/promises";
import { concurrentHandovers, concurrentHouseholds } from "./concurrency";
import { localDatabase } from "./local-db";

async function run() {
  const db = localDatabase();
  await db.connect();
  try {
    for (const file of ["001_rls.sql", "002_pet_transfers.sql", "003_pet_breed.sql", "004_companion_breeds.sql",
      "005_daily_care.sql", "006_family_invites.sql", "007_handover.sql", "008_pet_growth.sql",
      "009_first_care.sql", "010_accounts.sql", "011_reminders.sql", "012_form_safety.sql"]) {
      await db.query(await readFile(`supabase/tests/${file}`, "utf8"));
      console.log("通过", file);
    }
  } finally {
    await db.end();
  }
  await concurrentHouseholds();
  await concurrentHandovers();
}

run().catch((e) => { console.error(e.message); process.exitCode = 1; });
