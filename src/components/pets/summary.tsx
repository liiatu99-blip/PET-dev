import { Shared } from "../motion/routes";
import Image from "next/image";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { profileBreed } from "@/lib/pets/breeds";
import { Pictogram } from "./pictogram";
import { PortraitButton } from "./portrait-button";
import { avatarIndex, defaultPortrait, speciesGroup, unitTypes, type PetSummary } from "@/lib/pets/model";

const aquarium = avatarIndex("habitat", "水族");

type Portrait = Pick<PetSummary, "unit_type" | "species" | "avatar_url" | "breed">;

export function Avatar({ unit_type, species, breed, avatar_url, count, list }: Portrait & {
  count?: number; list?: boolean;
}) {
  const index = avatarIndex(unit_type, species);
  const tile = index % 9;
  const isPhoto = avatar_url && /^(data:image\/(webp|png|jpeg);base64,|blob:|https:\/\/)/i.test(avatar_url);
  const portrait = unit_type !== "habitat" ? profileBreed(species, breed) : undefined;
  const fallback = defaultPortrait(unit_type, species);
  const src = portrait ? (list && portrait.pose ? portrait.pose : portrait.image)
    : fallback ? `/friends/${fallback}.webp` : null;
  if (src && !isPhoto) {
    return (
      <span key={src} className="pet-avatar" data-species={index} aria-hidden="true">
        <Image className="breed-portrait" src={src} loading={list ? "lazy" : "eager"}
          unoptimized width={256} height={256} alt="" />
      </span>
    );
  }
  if (!isPhoto && index === aquarium && count === 0) {
    return <span className="pet-avatar" data-species={index} aria-hidden="true"><Pictogram name="emptyTank" /></span>;
  }
  return (
    <span key={isPhoto ? "photo" : index} className="pet-avatar" data-species={index} aria-hidden="true">
      {isPhoto
        ? <Image src={avatar_url} alt="" unoptimized width={256} height={256} referrerPolicy="no-referrer" />
        : <span className={index < 9 ? "portrait-main" : "portrait-groups"}
            style={{ backgroundPosition: `${(tile % 3) * 50}% ${Math.floor(tile / 3) * 50}%` }} />}
    </span>
  );
}

type UnitProps = { unit: PetSummary; growth?: string; habitat?: string; count?: number };

export function Summary({ unit, growth, habitat, count = 0, heading = false }: UnitProps & { heading?: boolean }) {
  const Name = heading ? "h1" : "strong";
  const known = unit.unit_type !== "habitat" ? profileBreed(unit.species, unit.breed) : undefined;
  const subtitle = unit.unit_type === "habitat" ? `${count} 个成员` : habitat;
  const avatar = (
    <Shared name={`portrait-${unit.id}`}>
      <Avatar {...unit} count={count} list={!heading} />
    </Shared>
  );
  return (
    <>
      {heading && unit.unit_type !== "habitat" && !unit.avatar_url
        ? <PortraitButton label={`和${unit.name}打个招呼`} scene={speciesGroup(unit.species)}>{avatar}</PortraitButton>
        : avatar}
      <div className="pet-identity">
        <div className="pet-name" data-long={unit.name.length > 10 || undefined}>
          <Name>{unit.name}</Name>
          <span className="pet-badge" data-type={unit.unit_type}>{unitTypes[unit.unit_type]}</span>
        </div>
        <p>{[known?.species ?? unit.species, known?.name ?? unit.breed, subtitle].filter(Boolean).join(" · ")}</p>
        {growth && <small className="growth-summary">{growth}</small>}
      </div>
    </>
  );
}

export function PetCard(props: UnitProps) {
  return (
    <Link className="pet-card" transitionTypes={["forward"]} href={`/pets/${props.unit.id}`}>
      <Summary {...props} />
      <ChevronRight className="shrink-0 text-muted" size={23} aria-hidden="true" />
    </Link>
  );
}
