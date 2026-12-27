import Link from "next/link";
import { FolderLock } from "lucide-react";

export default function PetNotFound() {
  return (
    <section className="pet-empty">
      <FolderLock aria-hidden="true" size={42} />
      <h1>无法查看这份档案</h1>
      <p>档案不存在，或不属于当前家庭。</p>
      <Link href="/pets" className="pet-btn">返回档案列表</Link>
    </section>
  );
}
