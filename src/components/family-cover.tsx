import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { Shared } from "./motion/routes";
import { requireFamily } from "@/lib/account";
import { Brand, Scene } from "./brand";

const covers = { care: "照护", pets: "档案", walks: "约遛", profile: "我的" } as const;

export async function FamilyCover({ page, children }: { page: keyof typeof covers; children?: ReactNode }) {
  const { household } = await requireFamily();
  const family = (
    <>
      <Image src="/friends/house.webp" width={26} height={26} alt="" unoptimized />
      <span className="truncate" title={household.name}>{household.name}</span>
    </>
  );
  return (
    <header className={`cover cover--${page}`}>
      <Shared name="pet-heading">
        <div className="cover-top">
          <Brand />
          {page === "profile" ? <div className="family-name">{family}</div>
            : <Link href="/profile" transitionTypes={["forward"]} className="family-name">{family}</Link>}
        </div>
      </Shared>
      <div className="cover-title">
        <h1>{covers[page]}</h1>
        {children}
      </div>
      <Scene name={page} />
    </header>
  );
}
