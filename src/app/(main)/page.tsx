import { supplySummary } from "@/lib/supplies/data";
import { FamilyCover } from "@/components/family-cover";
import { Daily } from "@/components/care/daily";
import { dailyLogs, dailyTasks, dailyTeam, signature } from "@/lib/care/data";
import { claimDeadline } from "@/lib/care/claims";
import { dayOfWeek, shanghaiTime } from "@/lib/care/plan";
import { familyData, listPets } from "@/lib/pets/data";
import { weekdays } from "@/lib/pets/model";

export const metadata = { title: "照护" };

export default async function Care() {
  const ctx = await familyData();
  const now = new Date();
  const { day, time } = shanghaiTime(now);
  const [units, tasks, logs, supplies, team] = await Promise.all([
    listPets(ctx), dailyTasks(ctx, { includeInactive: true }), dailyLogs(ctx, day), supplySummary(ctx, day), dailyTeam(ctx, day),
  ]);
  const date = day.split("-").map(Number);
  return (
    <div className={units.length ? "care-home" : "care-home care-start"}>
      <FamilyCover page="care">
        {units.length > 0 && <p className="care-date">{date[1]}月{date[2]}日 · 周{weekdays[dayOfWeek(day) - 1]}</p>}
      </FamilyCover>
      <Daily key={ctx.home + ctx.userId} home={ctx.home} user={ctx.userId} units={units} tasks={tasks}
        logs={logs} supplies={supplies} day={day} time={time} team={team} recheckAfter={claimDeadline(team, now.getTime())}
        stamp={signature(ctx, day, units, tasks, logs, supplies, team)} />
    </div>
  );
}
