import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { localDatabase } from "./local-db";

// 户主读小结与另一条连接上的写事务重叠。提交前后分别核对，不能拼出半条回执。
export async function concurrentHandoverToday() {
  const writer = localDatabase(), owner = localDatabase();
  const source = "test-handover-today-" + randomUUID();
  const uid = randomUUID(), helper = randomUUID();
  try {
    await Promise.all([writer.connect(), owner.connect()]);
    await owner.query("SET ROLE authenticated; SET statement_timeout='4s'");
    await owner.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [uid]);
    const { rows: [{ home }] } = await owner.query("SELECT public.create_household('接回年糕',$1) AS home", [source]);
    await writer.query("INSERT INTO public.household_members(household_id,user_id,display_name) VALUES($1,$2,'阿禾')", [home,helper]);
    const { rows: [{ pet }] } = await owner.query(
      "INSERT INTO public.pet_units(household_id,name,species,unit_type) VALUES($1,'年糕','猫','individual') RETURNING id AS pet", [home]);
    const { rows: [{ id, revision }] } = await owner.query(
      "INSERT INTO public.care_templates(household_id,pet_unit_id,title) VALUES($1,$2,'晚饭') RETURNING id,revision", [home,pet]);
    await owner.query("SELECT public.issue_handover($1,$2,'年糕','猫','小夏',now()+interval '1 day',$3,$4,NULL)",
      [home,pet,[id],[revision]]);
    const { rows: [{ grant, token, day }] } = await writer.query(
      "SELECT id AS grant,token,(now() AT TIME ZONE 'Asia/Shanghai')::date::text AS day FROM public.handover_grants WHERE household_id=$1", [home]);
    const read = async () => (await owner.query("SELECT * FROM public.handover_today($1,$2)", [home,grant])).rows[0];
    const browser = "b".repeat(64);
    await writer.query("SELECT public.handover_session($1,$2,'accept')", [token,browser]);
    await writer.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [helper]);
    await writer.query("SELECT public.change_care_claim($1,$2,$3,$4,'claim')", [home,id,revision,day]);
    await writer.query("BEGIN");
    await writer.query("SET LOCAL ROLE service_role");
    await writer.query("SELECT public.handover_session($1,$2,'record',$3,$4,$5)", [token,browser,id,randomUUID(),day]);
    const preparing = await read();
    assert.equal(preparing.plans[0].preparing, "阿禾");
    assert.equal(preparing.plans[0].by, null);
    assert.equal(preparing.recent_title, null);
    await writer.query("COMMIT");
    const done = await read();
    assert.equal(done.plans[0].by, "friend");
    assert.equal(done.plans[0].until, null);
    assert.equal(done.recent_title, "晚饭");

    await writer.query("BEGIN");
    await writer.query("SET LOCAL ROLE authenticated");
    await writer.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await writer.query("SELECT public.void_handover_log($1,$2,id) FROM public.care_logs WHERE handover_grant_id=$2", [home,grant]);
    await writer.query("SELECT public.revoke_handover($1,$2)", [home,grant]);
    const visible = await read();
    assert.equal(visible.revoked_at, null);
    assert.equal(visible.recent_title, "晚饭");
    await writer.query("COMMIT");
    const ended = await read();
    assert.ok(ended.revoked_at);
    assert.equal(ended.recent_title, null);
    assert.equal(ended.plans[0].by, null);
    assert.equal(ended.plans[0].until, null);
    console.log("通过 托管交接与接手、托管打卡和撤销同时发生，提交前后状态一致");
  } finally {
    await owner.end();
    try {
      await writer.query("ROLLBACK");
      await writer.query("DELETE FROM public.care_logs WHERE household_id IN (SELECT id FROM public.households WHERE source_channel=$1)", [source]);
      await writer.query("DELETE FROM public.households WHERE source_channel=$1", [source]);
    } finally { await writer.end(); }
  }
}

// 用两条成员连接真正排队，核对拿到模板锁之后看到的状态。不能只测两次顺序调用。
export async function concurrentCareClaims() {
  const root = localDatabase(), first = localDatabase(), next = localDatabase();
  const source = "test-care-claim-" + randomUUID();
  const owner = randomUUID(), helper = randomUUID();
  try {
    await Promise.all([root.connect(), first.connect(), next.connect()]);
    for (const [db, user] of [[first, owner], [next, helper]] as const) {
      await db.query("SET ROLE authenticated; SET statement_timeout='8s'");
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    }
    const { rows: [{ home }] } = await first.query("SELECT public.create_household('小家',$1) AS home", [source]);
    await root.query("INSERT INTO public.household_members(household_id,user_id) VALUES ($1,$2)", [home, helper]);
    const { rows: [{ pet }] } = await first.query(
      "INSERT INTO public.pet_units(household_id,name,species,unit_type) VALUES($1,'年糕','猫','individual') RETURNING id AS pet", [home]);
    const { rows: tasks } = await first.query(`INSERT INTO public.care_templates(household_id,pet_unit_id,title)
      VALUES ($1,$2,'晚饭'),($1,$2,'换水'),($1,$2,'梳毛') RETURNING id,revision`, [home, pet]);
    const { rows: [{ pid, day }] } = await next.query("SELECT pg_backend_pid() AS pid,(now() AT TIME ZONE 'Asia/Shanghai')::date::text AS day");
    const claim = (db: typeof next, i: number) => db.query(
      "SELECT public.change_care_claim($1,$2,$3,$4,'claim') AS id", [home,tasks[i].id,tasks[i].revision,day]);
    const record = (db: typeof next, i: number) => db.query(
      "SELECT public.save_care($1,$2,$3,$4,$5,$6)", [home,pet,tasks[i].id,tasks[i].revision,day,randomUUID()]);
    async function commitWhenBlocked() {
      const limit = Date.now() + 4000;
      while (Date.now() < limit) {
        const { rows: [{ waiting }] } = await root.query("SELECT cardinality(pg_blocking_pids($1))>0 AS waiting", [pid]);
        if (waiting) { await first.query("COMMIT"); return; }
      }
      throw new Error("第二个事务没有等待模板锁");
    }
    await first.query("BEGIN");
    const winner = (await claim(first, 0)).rows[0].id;
    await Promise.all([assert.rejects(claim(next, 0), { code: "PT409" }), commitWhenBlocked()]);
    const visible = await next.query("SELECT claimed_by,claim_id FROM public.care_claims WHERE household_id=$1", [home]);
    assert.deepEqual(visible.rows, [{ claimed_by: owner, claim_id: winner }]);
    await first.query("SELECT public.change_care_claim($1,$2,$3,$4,'release',$5)", [home,tasks[0].id,tasks[0].revision,day,winner]);

    await first.query("BEGIN");
    await record(first, 0);
    await Promise.all([assert.rejects(claim(next, 0), { code: "PT409" }), commitWhenBlocked()]);
    await first.query("BEGIN");
    await claim(first, 1);
    await Promise.all([record(next, 1), commitWhenBlocked()]);
    await first.query("BEGIN");
    await first.query("UPDATE public.care_templates SET title='晚间梳毛' WHERE id=$1", [tasks[2].id]);
    await Promise.all([assert.rejects(claim(next, 2), { code: "PT409" }), commitWhenBlocked()]);
    assert.equal((await root.query("SELECT FROM public.care_claims WHERE household_id=$1", [home])).rowCount, 0);
    assert.equal((await root.query("SELECT FROM public.care_logs WHERE household_id=$1 AND voided_at IS NULL", [home])).rowCount, 2);
    console.log("通过 双人接手争用、打卡和接手两种锁顺序、排队时模板更新");
  } finally {
    await Promise.allSettled([first.end(), next.end()]);
    try {
      await root.query("DELETE FROM public.care_logs WHERE household_id IN (SELECT id FROM public.households WHERE source_channel=$1)", [source]);
      await root.query("DELETE FROM public.households WHERE source_channel=$1", [source]);
    } finally { await root.end(); }
  }
}

export async function concurrentHouseholds() {
  const root = localDatabase();
  const left = localDatabase();
  const right = localDatabase();
  const source = "test-family-" + randomUUID();
  const owner = randomUUID();
  const guest = randomUUID();
  const third = randomUUID();
  const user = async (db: typeof left, id: string) => {
    await db.query("SET ROLE authenticated");
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
  };
  const create = (db: typeof left) => db.query("SELECT public.create_household('家', $1) AS id", [source]);
  try {
    await Promise.all([root.connect(), left.connect(), right.connect()]);
    await Promise.all([user(left, owner), user(right, owner)]);
    const [a, b] = await Promise.all([create(left), create(right)]);
    const home = a.rows[0].id;
    assert.equal(home, b.rows[0].id);
    const { rows: [invite] } = await left.query("SELECT * FROM public.family_invitation($1,'issue')", [home]);
    await Promise.all([user(left, guest), user(right, third)]);
    const join = (db: typeof left, code: string, id: string) =>
      db.query("SELECT * FROM public.join_family($1,$2,'小南')", [code, id]);
    const race = await Promise.allSettled([join(left, invite.code, invite.invite_id), join(right, invite.code, invite.invite_id)]);
    assert.equal(race.filter((p) => p.status === "fulfilled").length, 1);
    const conflict = race.find((p) => p.status === "rejected");
    assert.equal(conflict?.reason.code, "PT409");
    const remaining = race[0].status === "rejected" ? guest : third;
    await user(left, owner);
    const { rows: [next] } = await left.query("SELECT * FROM public.family_invitation($1,'issue')", [home]);
    await Promise.all([user(left, remaining), user(right, remaining)]);
    const together = await Promise.allSettled([
      left.query("SELECT * FROM public.join_family($1,$2,'小东')", [next.code, next.invite_id]),
      create(right),
    ]);
    assert.equal(together[1].status, "fulfilled");
    if (together[0].status === "rejected") assert.equal(together[0].reason.code, "PT409");
    const members = await root.query("SELECT user_id, household_id FROM public.household_members WHERE user_id=ANY($1::uuid[])",
      [[owner, guest, third]]);
    assert.equal(members.rows.length, 3);
    assert.equal(new Set(members.rows.map((row) => row.user_id)).size, 3);
    if (together[1].status === "fulfilled") assert.equal(together[1].value.rows[0].id,
      members.rows.find((row) => row.user_id === remaining).household_id);
    await Promise.all([user(left, owner), user(right, owner)]);
    const first = (db: typeof left) => db.query(
      "SELECT public.start_first_pet($1,'individual','猫','栗子',$2)", [home, JSON.stringify([
        { title: "铲屎", field_type: "boolean", schedule_cron: "daily" },
      ])]);
    const pair = await Promise.allSettled([first(left), first(right)]);
    assert.equal(pair.filter((p) => p.status === "fulfilled").length, 1);
    assert.equal(pair.find((p) => p.status === "rejected")?.reason.code, "PT409");
    assert.equal((await root.query("SELECT id FROM public.care_templates WHERE household_id=$1", [home])).rowCount, 1);
    console.log("通过 并发首档和首批模板只创建一次");
    const request = randomUUID();
    const profile = (db: typeof left) => db.query(
      "SELECT public.create_pet_once($1,$2,$3,4.15,'千克') AS id",
      [home, request, JSON.stringify({ name: "团团", unit_type: "individual", species: "猫" })]);
    const [firstWrite, retry] = await Promise.all([profile(left), profile(right)]);
    const pet = firstWrite.rows[0].id;
    assert.equal(pet, retry.rows[0].id);
    assert.equal((await root.query("SELECT id FROM public.care_logs WHERE pet_unit_id=$1", [pet])).rowCount, 1);
    const preset = (db: typeof left) => db.query(
      "SELECT public.create_care_templates($1,$2,$3,$4,true)",
      [home, randomUUID(), pet, JSON.stringify([{ title: "梳毛", field_type: "boolean", schedule_cron: "daily" }])]);
    await user(right, race[0].status === "fulfilled" ? guest : third);
    await Promise.all([preset(left), preset(right)]);
    assert.equal((await root.query("SELECT id FROM public.care_templates WHERE pet_unit_id=$1", [pet])).rowCount, 1);
    console.log("通过 并发建档重试和两位家人同时添加常用模板");

    const need = (db: typeof left, spec: string) => db.query(
      "SELECT public.change_supply($1,'add',p_name=>'主粮',p_spec=>$2)", [home, spec]);
    const needs = await Promise.allSettled([need(left, "2 kg"), need(right, "２ＫＧ")]);
    assert.equal(needs.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(needs.find((r) => r.status === "rejected")?.reason.code, "23505");
    const { rows: supplies } = await left.query("SELECT id, revision FROM public.household_supplies WHERE household_id=$1", [home]);
    assert.equal(supplies.length, 1);
    const claim = (db: typeof left) => db.query("SELECT public.change_supply($1,'claim',$2,$3)",
      [home, supplies[0].id, supplies[0].revision]);
    const claims = await Promise.allSettled([claim(left), claim(right)]);
    assert.equal(claims.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(claims.find((r) => r.status === "rejected")?.reason.code, "PT409");
    const buyer = claims[0].status === "fulfilled" ? owner : race[0].status === "fulfilled" ? guest : third;
    assert.equal((await left.query("SELECT claimed_by FROM public.household_supplies WHERE id=$1",
      [supplies[0].id])).rows[0].claimed_by, buyer);
    console.log("通过 同款用品并发去重和两人同时认领");
    console.log("通过 并发建家、同码争用、同账号建家与入户互斥");
  } finally {
    await Promise.allSettled([left.end(), right.end()]);
    try {
      await root.query("DELETE FROM public.households WHERE source_channel=$1", [source]);
    } finally { await root.end(); }
  }
}

// 两个连接先抢接收，再让家人和照护人同时记录。撤销持锁期间排入一笔新的按需提交。
export async function concurrentHandovers() {
  const root = localDatabase();
  const owner = localDatabase();
  const a = localDatabase();
  const b = localDatabase();
  const source = "test-grant-" + randomUUID();
  const uid = randomUUID();
  try {
    await Promise.all([root.connect(), owner.connect(), a.connect(), b.connect()]);
    await owner.query("SET ROLE authenticated");
    await owner.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [uid]);
    await Promise.all([a.query("SET ROLE service_role"), b.query("SET ROLE service_role")]);
    const { rows: [home] } = await owner.query("SELECT public.create_household('样例', $1) AS id", [source]);
    const { rows: [pet] } = await owner.query(
      "INSERT INTO public.pet_units(household_id,name,species,unit_type) VALUES($1,'栗子','猫','individual') RETURNING id",
      [home.id]);
    const { rows: tasks } = await owner.query(
      `INSERT INTO public.care_templates(household_id,pet_unit_id,title,schedule_cron)
        VALUES($1,$2,'换水','daily'),($1,$2,'梳毛','custom') RETURNING id,revision,schedule_cron`, [home.id, pet.id]);
    const daily = tasks.find((item) => item.schedule_cron === "daily");
    const custom = tasks.find((item) => item.schedule_cron === "custom");
    // 同一天早些时候按需记录过，家人与托管人仍应能竞争唯一的计划记录。
    await root.query(`INSERT INTO public.care_logs(household_id,pet_unit_id,template_id,task_date,executor_name,on_demand)
      VALUES($1,$2,$3,(now() AT TIME ZONE 'Asia/Shanghai')::date,'家人',true)`, [home.id, pet.id, daily.id]);
    await owner.query(`SELECT public.issue_handover($1,$2,'栗子','猫','小夏',now()+interval '1 hour',$3,$4,NULL)`,
      [home.id, pet.id, tasks.map((item) => item.id), tasks.map((item) => item.revision)]);
    const { rows: [grant] } = await root.query(
      `SELECT id,token,(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date::text AS day
        FROM public.handover_grants WHERE household_id=$1`, [home.id]);
    const claim = (db: typeof a, cookie: string) =>
      db.query("SELECT public.handover_session($1,$2,'accept')", [grant.token, cookie]);
    const race = await Promise.allSettled([claim(a, "a".repeat(64)), claim(b, "b".repeat(64))]);
    assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(race.find((r) => r.status === "rejected")?.reason.code, "PT410");
    const cookie = (race[0].status === "fulfilled" ? "a" : "b").repeat(64);
    const save = (db: typeof a, task: string, request = randomUUID()) =>
      db.query("SELECT public.handover_session($1,$2,'record',$3,$4,$5)", [grant.token, cookie, task, request, grant.day]);
    const together = await Promise.allSettled([
      owner.query("SELECT public.save_care($1,$2,$3,$4,$5,$6)", [home.id, pet.id, daily.id, daily.revision, grant.day, randomUUID()]),
      save(a, daily.id),
    ]);
    assert.equal(together.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(together.find((r) => r.status === "rejected")?.reason.code, "PT409");
    const req = randomUUID();
    await Promise.all([save(a, custom.id, req), save(b, custom.id, req)]);
    await owner.query("BEGIN");
    await owner.query("SELECT public.revoke_handover($1,$2)", [home.id, grant.id]);
    const queued = assert.rejects(save(b, custom.id), { code: "PT410" });
    await owner.query("COMMIT");
    await queued;
    const records = await root.query("SELECT on_demand FROM public.care_logs WHERE household_id=$1", [home.id]);
    assert.equal(records.rowCount, 3);
    assert.equal(records.rows.filter((row) => !row.on_demand).length, 1);
    console.log("通过 托管单次接收、家庭与托管同时打卡、重试去重、撤销与提交互斥");
  } finally {
    await Promise.allSettled([owner.end(), a.end(), b.end()]);
    try {
      await root.query("DELETE FROM public.care_logs WHERE household_id IN (SELECT id FROM public.households WHERE source_channel=$1)", [source]);
      await root.query("DELETE FROM public.households WHERE source_channel=$1", [source]);
    } finally { await root.end(); }
  }
}
