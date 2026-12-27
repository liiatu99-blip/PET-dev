import { shanghaiTime } from "@/lib/care/plan";
import { ProfileForm } from "@/components/pets/profile-form";
import { familyData, habitatMemberCount, listHabitats, petById } from "@/lib/pets/data";

export const metadata = { title: "编辑档案" };

export default async function EditPet({ params }: { params: Promise<{ id: string }> }) {
  const [ctx, { id }] = await Promise.all([familyData(), params]);
  const pet = await petById(ctx, id);
  const environment = pet.unit_type === "habitat";
  return <ProfileForm key={pet.id} home={ctx.home} today={shanghaiTime(new Date()).day} pet={pet} initialType={pet.unit_type}
    habitats={environment ? [] : await listHabitats(ctx)}
    memberCount={environment ? await habitatMemberCount(ctx, id) : undefined} />;
}
