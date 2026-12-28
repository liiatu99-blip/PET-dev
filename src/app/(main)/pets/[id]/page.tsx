import { requireFamily } from "@/lib/account";
import { Weigh } from "@/components/pets/growth";
import { ageLabel, weightChange } from "@/lib/pets/growth";
import { shanghaiTime } from "@/lib/care/plan";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { EditRecord } from "@/components/care/record";
import { RememberPet } from "@/components/pets/remember";
import { PetCard, Summary } from "@/components/pets/summary";
import { QuickSetup, Templates } from "@/components/pets/templates";
import { MovePet } from "@/components/pets/transfer";
import { Trends } from "@/components/pets/trends";
import { familyData, historyPage, listHabitats, listPets, listTemplates, petById, recentWeights, trendPoints } from "@/lib/pets/data";
import { displayTime, habitatNames, moveTitle, timeline, trends } from "@/lib/pets/history";
import { readBio, readMedicalNotes, recommendations, speciesGroup, type Pet } from "@/lib/pets/model";

export const metadata = { title: "档案详情" };

function Notes({ pet }: { pet: Pick<Pet, "public_bio" | "private_medical_notes"> }) {
  const bio = readBio(pet.public_bio);
  const notes = readMedicalNotes(pet.private_medical_notes);
  const zones = [
    { title: "公开名片区", hint: "用于后续约遛展示，目前仅家庭可见", color: "public-zone",
      fields: { 性格标签: bio.personality, "体型/大小": bio.size, 偏好玩法: bio.play_styles, 简介: bio.intro } },
    { title: "家庭私密区", hint: "仅本家庭成员可见，绝不对外公开", color: "private-zone",
      fields: { 过敏史: notes.allergies, "疫苗/病历备注": notes.medical, 喂养注意事项: notes.feeding } },
  ].filter((zone) => Object.values(zone.fields).some(Boolean));
  if (!zones.length) return null;
  return (
    <details className="pet-notes">
      <summary>查看档案资料<ChevronDown size={17} aria-hidden="true" /></summary>
      {zones.map((zone) =>
        <section key={zone.color} className={`note-zone ${zone.color}`}>
          <h2>{zone.title}</h2><p>{zone.hint}</p>
          <dl>{Object.entries(zone.fields).map(([label, value]) => value &&
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>)}
    </details>
  );
}

type DetailProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; setup?: string; metric?: string; range?: string; cursor?: string }>;
};

export default async function PetDetail({ params, searchParams }: DetailProps) {
  const [ctx, { id }, query, { role }] = await Promise.all([familyData(), params, searchParams, requireFamily()]);
  const pet = await petById(ctx, id);
  const environment = pet.unit_type === "habitat";
  const tab = query.tab === "environment" || query.tab === "history" ? query.tab : "templates";
  const range = query.range === "all" || query.range === "90" ? query.range : "30";
  const metric = query.metric === "weight" ? "weight" : undefined;
  const [habitats, members, templates, history, values, weights] = await Promise.all([
    listHabitats(ctx),
    environment ? listPets(ctx, id) : [],
    tab !== "environment" ? listTemplates(ctx, id) : [],
    tab === "history" || (tab === "environment" && !environment)
      ? historyPage(ctx, id, query.cursor, tab === "environment") : null,
    tab === "history" ? trendPoints(ctx, id, range) : [],
    pet.unit_type === "individual" ? recentWeights(ctx, id) : [],
  ]);
  const moves = history?.moves ?? [];
  const logs = history?.logs ?? [];
  const pageLink = (cursor?: string) => ({
    pathname: "/pets/" + id,
    query: { tab, ...(tab === "history" && { range }), ...(metric && { metric }), ...(cursor && { cursor }) },
    hash: "records",
  });
  const pager = history && (history.older || history.newer) && (
    <nav className="history-pages" aria-label="历史翻页">
      {history.newer && <Link prefetch={false} href={pageLink(history.newer)}>较新记录</Link>}
      {history.older && <Link prefetch={false} href={pageLink(history.older)}>更早记录</Link>}
    </nav>
  );
  const latestLink = history?.newer && <Link prefetch={false} className="history-latest" href={pageLink()}>回到最新</Link>;
  const byTemplate = new Map(templates.map((task) => [task.id, task]));
  const today = shanghaiTime(new Date()).day;
  const age = ageLabel(pet.birth_date, today, pet.estimated_birth);
  const labels = [age, pet.sex === "male" ? "公" : pet.sex === "female" ? "母" : null,
    pet.neutered === null ? null : pet.neutered ? "已绝育" : "未绝育", pet.group_size && `共 ${pet.group_size} 只`].filter(Boolean);
  const [weight, previous] = weights;
  const change = weightChange(weight, previous);
  const weightUnit = weight ? (["克", "g"].includes(weight.unit_label ?? "") ? "克" : "千克")
    : ["犬", "猫", "兔子"].includes(speciesGroup(pet.species)) ? "千克" : "克";
  const presets = recommendations(pet.species, pet.breed, pet.unit_type);
  const aquarium = speciesGroup(pet.species) === "水族";
  // 一键添加的模板共用创建时间，展示时保持勾选列表的顺序（例如早饭在晚饭前）。
  if (tab === "templates" && templates.length > 1) {
    const rank = new Map(presets.map((item, i) => [item.title, i]));
    templates.sort((a, b) => {
      if (a.created_at !== b.created_at) {
        if (!a.created_at || !b.created_at) return a.created_at ? -1 : 1;
        return a.created_at < b.created_at ? -1 : 1;
      }
      return (rank.get(a.title) ?? presets.length) - (rank.get(b.title) ?? presets.length);
    });
  }
  const names = habitatNames(habitats);
  const current = pet.current_habitat_id;
  const location = current ? names.get(current) : undefined;
  const setup = tab === "templates" && query.setup === "1" && !templates.length;
  const tabs = { templates: "照护模板", environment: environment ? "当前成员" : "环境迁移", history: "历史记录" };

  return (
    <>
      <RememberPet id={id} home={ctx.home} user={ctx.userId} />
      <div className="pet-row pet-toolbar">
        <Link href="/pets" transitionTypes={["back"]}><ArrowLeft size={24} aria-hidden="true" />全部档案</Link>
        <Link href={`/pets/${id}/edit`} transitionTypes={["forward"]}><Image src="/friends/pencil.webp" width={22} height={22} unoptimized alt="" />编辑档案</Link>
      </div>
      <div className="pet-overview">
        <Summary unit={pet} heading habitat={location} count={members.length} />
      </div>
      {!setup && <div className="growth-info">
        {!!labels.length && <strong>{labels.join(" · ")}</strong>}
        {pet.arrived_on && <span>{pet.arrived_on} {environment ? "启用" : "到家"}</span>}
        {pet.birth_date && !pet.estimated_birth && <span>{pet.birth_date} 出生</span>}
        {pet.unit_type === "individual" && <div className="growth-weight">
          <Image src="/friends/weight.webp" alt="" width={40} height={38} unoptimized />
          {weight ? <Link href={`/pets/${id}?tab=history&metric=weight#weight-chart`}>
            <strong>{weight.value_number} {weight.unit_label}</strong>
            {change && <span>{change}</span>}
            <small>{weight.task_date} · 看曲线</small>
          </Link> : <span>还没称过体重</span>}
          <Weigh id={id} name={pet.name} unit={weightUnit} />
        </div>}
      </div>}
      <Notes pet={pet} />
      {setup ? <QuickSetup id={id} choices={presets} /> : (
        <>
          <div className="pet-tabs" role="group" aria-label="档案内容">
            {Object.entries(tabs).map(([key, label]) => (
              <Link key={key} aria-current={tab === key ? "page" : undefined}
                href={key === "templates" ? `/pets/${id}` : `/pets/${id}?tab=${key}`} scroll={false}>{label}</Link>
            ))}
          </div>
          {tab === "templates" && <Templates individual={pet.unit_type === "individual"} id={id} templates={templates} choices={presets} />}
          {tab === "templates" && role === "owner" && templates.some((t) => t.is_active) &&
            <Link className="hand-link" href={`/profile/handover?pet=${id}`} transitionTypes={["forward"]}>
              <Image src="/friends/mail.webp" alt="" width={50} height={44} unoptimized />
              <span>限时托管<small>请朋友照看{pet.name}</small></span><ChevronRight size={20} />
            </Link>}
          {tab === "environment" && (environment ? (
            <section>
              <h2 className="pet-section-heading">{aquarium ? "当前缸内成员列表" : "当前环境里的成员"}</h2>
              {members.length ? <div className="pet-cards">
                {members.map((m) => <PetCard key={m.id} unit={m} />)}
              </div> : <p className="quiet-state">这个环境里还没有成员。</p>}
            </section>
          ) : (
            <section>
              <h2 className="pet-section-heading">当前环境</h2>
              {current && location ?
                <Link href={`/pets/${current}`} className="current-habitat" transitionTypes={["forward"]}>
                  <Image src="/friends/house.webp" width={26} height={26} unoptimized alt="" /><span>{location}</span>
                  <ChevronRight size={20} aria-hidden="true" />
                </Link> : <p className="current-habitat">暂未绑定环境</p>}
              <MovePet aquarium={aquarium} id={id} current={current} habitats={habitats} />
              <div className="pet-row" id="records"><h2 className="pet-section-heading transfer-title">迁移历史</h2>{latestLink}</div>
              {!moves.length && <p className="quiet-state">还没有迁移记录。</p>}
              <ol className="pet-timeline transfers">
                {moves.map((move) => <li key={move.id}>
                  <span className="pet-symbol"><RefreshCw size={18} aria-hidden="true" /></span>
                  <strong>{moveTitle(move, names)}</strong>
                  <time dateTime={move.transferred_at ?? undefined}>{displayTime(move.transferred_at)}</time>
                  {move.note && <p>{move.note}</p>}
                </li>)}
              </ol>
              {pager}
            </section>
          ))}
          {tab === "history" && (
            <>
              <Trends key={id + (metric ?? "")} pet={id} initial={metric} range={range} cursor={history?.cursor}
                series={trends(values, templates, weight ? weightUnit : undefined)} />
              <section>
                <div className="pet-row" id="records"><h2 className="pet-section-heading">全部记录</h2>{latestLink}</div>
                {!moves.length && !logs.length && <p className="quiet-state">
                  <Image src="/friends/clock.webp" width={46} height={48} alt="" unoptimized className="mx-auto mb-3" />
                  这里还没有历史记录。
                </p>}
                <ol className="pet-timeline history">
                  {timeline(logs, moves, templates, habitats, history?.keys).map((event) => {
                    const log = event.kind === "log" ? event.log : null;
                    const task = log?.template_id ? byTemplate.get(log.template_id) : null;
                    return (
                    <li key={event.kind + event.id} data-kind={event.kind} data-void={!!log?.voided_at}>
                      <strong>{event.title}</strong>
                      <time dateTime={event.at ?? undefined}>{displayTime(event.at)}
                        {event.kind === "log" && ` · ${event.note}`}
                      </time>
                      {event.kind === "log" ? <>
                        <p>当时环境 · {event.snapshot}</p>
                        {event.change && <p className="care-audit">{event.change} · {
                          displayTime(event.log.voided_at ?? event.log.logged_at)
                        }</p>}
                        {task && log?.record_type && !log.voided_at && log.executor_user_id === ctx.userId &&
                          <EditRecord task={task} log={log} />}
                        {log?.measurement === "weight" && !log.template_id && !log.voided_at && log.executor_user_id === ctx.userId &&
                          <Weigh id={id} name={pet.name} unit={log.unit_label ?? weightUnit} log={log} />}
                      </> : event.note && <p>{event.note}</p>}
                    </li>
                    );
                  })}
                </ol>
                {pager}
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}
