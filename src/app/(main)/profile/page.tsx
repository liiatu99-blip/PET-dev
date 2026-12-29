import Link from "next/link";
import { ChevronRight } from "lucide-react";
import Image from "next/image";
import { Pictogram } from "@/components/pets/pictogram";
import { FamilyCover } from "@/components/family-cover";
import { FamilyMembers } from "@/components/family-members";
import { familyData } from "@/lib/pets/data";
import { SignOut } from "@/components/sign-out";
import { requireFamily } from "@/lib/account";

export const metadata = { title: "我的" };

export default async function Profile() {
  const [{ email, household, role }, { db, home, userId }] = await Promise.all([requireFamily(), familyData()]);
  const [members, invite] = await Promise.all([
    db.from("household_members").select("user_id, role, display_name").eq("household_id", home).order("joined_at"),
    role === "owner" ? db.rpc("family_invitation", { p_home: home }).maybeSingle() : null,
  ]);
  if (members.error || invite?.error) throw new Error("暂时无法读取家庭成员。");
  return (
    <>
      <FamilyCover page="profile" />
      <FamilyMembers home={home} user={userId} members={members.data} invitation={invite?.data ?? null} />
      <Link className="profile-action supply-link" href="/supplies?from=profile" transitionTypes={["forward"]}>
        <Pictogram name="notes" />
        <span>全家补货单<small>记住常买的款式，和家人分头买</small></span><ChevronRight size={20} />
      </Link>
      {role === "owner" && <Link className="profile-action hand-link" href="/profile/handover" transitionTypes={["forward"]}>
        <Image src="/friends/mail.webp" alt="" width={52} height={46} unoptimized />
        <span>限时托管<small>选几件事，请朋友帮忙照看</small></span><ChevronRight size={20} />
      </Link>}
      <Link className="profile-action account-link" href="/account" transitionTypes={["forward"]}>
        <Image src="/friends/pencil.webp" alt="" width={52} height={46} unoptimized />
        <span>账号与数据<small>修改密码、导出数据或注销账号</small></span><ChevronRight size={20} />
      </Link>
      <dl className="profile-list">
        <div><dt><Image src="/friends/house.webp" alt="" width={26} height={26} unoptimized />家庭名称</dt><dd>{household.name}</dd></div>
        <div><dt><Image src="/friends/member.webp" alt="" width={26} height={26} unoptimized />家庭身份</dt><dd>{role === "owner" ? "户主" : "家庭成员"}</dd></div>
        <div><dt><Image src="/friends/mail.webp" alt="" width={26} height={26} unoptimized />登录邮箱</dt><dd>{email ?? "未绑定"}</dd></div>
      </dl>
      <SignOut />
    </>
  );
}
