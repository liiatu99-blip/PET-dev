import { shanghaiTime } from "@/lib/care/plan";
import { ProfileForm } from "@/components/pets/profile-form";
import { familyData, listHabitats } from "@/lib/pets/data";
import { unitTypes, type UnitType } from "@/lib/pets/model";

export const metadata = { title: "新建档案" };

export default async function NewPet({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const [{ type }, ctx] = await Promise.all([searchParams, familyData()]);
  const initial = type && Object.hasOwn(unitTypes, type) ? type as UnitType : "individual";
  return <ProfileForm key={ctx.home} today={shanghaiTime(new Date()).day} initialType={initial} home={ctx.home} habitats={await listHabitats(ctx)} />;
}
