import Link from "next/link";
import { Plus } from "lucide-react";
import { FamilyCover } from "@/components/family-cover";
import { Avatar, PetCard } from "@/components/pets/summary";
import { ageLabel } from "@/lib/pets/growth";
import { shanghaiTime } from "@/lib/care/plan";
import { familyData, listPetCards } from "@/lib/pets/data";
import { memberCounts, unitTypes } from "@/lib/pets/model";

export const metadata = { title: "档案" };

const starters = [
  { type: "individual", species: "犬", description: "一只宠物，如小狗或鹦鹉" },
  { type: "group", species: "水族", description: "一起照顾的一群鱼或鸟" },
  { type: "habitat", species: "水族", description: "鱼缸、鸟笼或饲养箱" },
] as const;

export default async function Pets({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const [pets, { type }] = await Promise.all([familyData().then(listPetCards), searchParams]);
  const filter = type && Object.hasOwn(unitTypes, type) ? type : "all";
  const visible = filter === "all" ? pets : pets.filter((p) => p.unit_type === filter);
  const names = new Map(pets.filter((p) => p.unit_type === "habitat").map((p) => [p.id, p.name]));
  const counts = memberCounts(pets);
  const today = shanghaiTime(new Date()).day;
  function growth(unit: typeof pets[number]) {
    const last = unit.care_logs[0];
    return [
      ageLabel(unit.birth_date, today, unit.estimated_birth),
      last && `${last.value_number} ${last.unit_label}`,
      unit.group_size && `共 ${unit.group_size} 只`,
    ].filter(Boolean).join(" · ");
  }

  return (
    <>
      <FamilyCover page="pets">
        <Link className="pet-btn" transitionTypes={["forward"]} href={filter === "all" ? "/pets/new" : `/pets/new?type=${filter}`}>
          <Plus size={20} aria-hidden="true" />新建档案
        </Link>
      </FamilyCover>
      <div className="pet-tabs pet-filters" role="group" aria-label="按类型筛选">
        {Object.entries({ all: "全部", ...unitTypes }).map(([value, label]) => (
          <Link key={value} href={value === "all" ? "/pets" : `/pets?type=${value}`} scroll={false}
            aria-current={filter === value ? "page" : undefined}>{label}</Link>
        ))}
      </div>
      {visible.length ? (
        <div className="pet-cards" key={filter}>
          {visible.map((unit) => (
            <PetCard key={unit.id} unit={unit} count={counts.get(unit.id)} growth={growth(unit)}
              habitat={unit.current_habitat_id ? names.get(unit.current_habitat_id) : undefined} />
          ))}
        </div>
      ) : (
        <section className="pet-start" key={filter}>
          <h2>{pets.length ? "暂时没有这类档案" : "为家里的宠物建档"}</h2>
          {starters.filter(({ type }) => filter === "all" || filter === type).map(({ type, species, description }) => (
            <Link className="start-row" transitionTypes={["forward"]} href={`/pets/new?type=${type}`} key={type}
              aria-label={`新建${unitTypes[type]}档案`}>
              <Avatar unit_type={type} species={species} breed={null} avatar_url={null} />
              <div className="pet-identity">
                <strong>{unitTypes[type]}</strong>
                <p>{description}</p>
              </div>
              <Plus size={22} aria-hidden="true" />
            </Link>
          ))}
        </section>
      )}
    </>
  );
}
