"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Camera, ChevronRight } from "lucide-react";
import { breedNoun, findBreed, isBreedSpecies, legacyBreed, pickerTitle, profileBreed, speciesOptions } from "@/lib/pets/breeds";
import {
  avatarTypes, maxAvatarBytes, readBio, readMedicalNotes, speciesArt, speciesGroup, unitTypes,
  type Habitat, type Pet, type PetSummary, type UnitType,
} from "@/lib/pets/model";
import type { Basics } from "@/lib/pets/growth";
import { PetBasics } from "./growth";
import { Pictogram } from "./pictogram";
import { Avatar } from "./summary";
import { PortraitButton } from "./portrait-button";
import { useSubmit } from "./use-submit";

const BreedPicker = dynamic(() => import("./breed-picker"));

type Profile = PetSummary & Basics & Pick<Pet, "revision" | "public_bio" | "private_medical_notes">;

function PhotoField({ type, species, breed, initial, memberCount, onPhoto }: {
  onPhoto: (file: File | null) => void;
  type: UnitType; species: string; breed: string; initial?: string | null; memberCount: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState(initial ?? null);
  const [error, setError] = useState("");
  useEffect(() => () => {
    if (photo?.startsWith("blob:")) URL.revokeObjectURL(photo);
  }, [photo]);

  function choose(file?: File) {
    if (!file) return;
    if (!file.size || !avatarTypes.includes(file.type) || file.size > maxAvatarBytes) {
      if (input.current) input.current.value = "";
      setError("请选择不超过 6 兆的 JPG、PNG 或 WebP 图片。");
      return;
    }
    setError("");
    onPhoto(file);
    setPhoto(URL.createObjectURL(file));
  }

  function reset() {
    if (input.current) input.current.value = "";
    onPhoto(null);
    setPhoto(null);
    setError("");
  }

  const displaySpecies = species.trim() || (type === "individual" ? "鸟类" : "水族");
  const kind = speciesGroup(displaySpecies);
  const bird = kind === "鸟类" ? profileBreed(displaySpecies, breed) : undefined;
  const perched = kind === "鸟类" && (!bird || (bird.section !== "其他鸟类" && bird.id !== "bp2"));
  const scene = photo ? "photo" : type === "habitat" ? "home"
    : kind === "鸟类" && !perched ? "flight" : kind;
  const portrait = <Avatar unit_type={type} species={displaySpecies} breed={breed} avatar_url={photo} count={memberCount} />;
  return (
    <div className="pet-photo" data-scene={scene}>
      {photo ? (
        <button type="button" aria-label="更换头像" className="photo-preview" onClick={() => input.current?.click()}>
          {portrait}
        </button>
      ) : <PortraitButton label="轻点插画互动" className="photo-preview">{portrait}</PortraitButton>}
      <input type="file" name="avatar" ref={input} hidden aria-label="选择头像图片"
        accept={avatarTypes.join(",")} onChange={(e) => choose(e.target.files?.[0])} />
      <input type="hidden" name="reset_avatar" value={photo === null ? "yes" : "no"} />
      <div className="photo-actions">
        <button type="button" onClick={() => input.current?.click()}>
          <Camera size={22} aria-hidden="true" />上传照片
        </button>
        {photo && <button type="button" onClick={reset}>默认头像</button>}
      </div>
      {photo && <p className="photo-hint">照片仅家庭可见，名片尚未发布</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}

function ProfileNotes({ pet, species }: { pet?: Profile; species: string }) {
  const bio = readBio(pet?.public_bio ?? null);
  const notes = readMedicalNotes(pet?.private_medical_notes ?? null);
  return (
    <>
      <section className="note-zone public-zone" aria-labelledby="public-heading">
        <header>
          <h2 id="public-heading"><Pictogram name="public" />公开名片区</h2>
          <p>用于后续约遛展示</p>
        </header>
        <p>名片还未发布，目前仅家庭成员可见。</p>
        <label>性格标签<input name="personality" defaultValue={bio.personality} maxLength={120}
          placeholder="如温和、好奇" /></label>
        <label>体型/大小<input name="size" defaultValue={bio.size} maxLength={40}
          placeholder="如小型、长约 5 厘米" /></label>
        <label>偏好玩法<input name="play_styles" defaultValue={bio.play_styles} maxLength={120}
          placeholder={speciesGroup(species) === "犬" ? "如慢走、不扑人" : "如探索、躲猫猫"} /></label>
        <label className="stacked">简介<textarea name="intro" defaultValue={bio.intro} maxLength={400}
          rows={2} placeholder="简单介绍一下这位小伙伴" /></label>
      </section>
      <section className="note-zone private-zone" aria-labelledby="private-heading">
        <header>
          <h2 id="private-heading"><Pictogram name="private" />家庭私密区</h2>
          <p>仅本家庭成员可见，绝不对外公开</p>
        </header>
        <label>过敏史<textarea rows={2} name="allergies" defaultValue={notes.allergies} maxLength={500}
          placeholder="如对鸡肉过敏" /></label>
        <label>疫苗/病历备注<textarea rows={2} name="medical" defaultValue={notes.medical} maxLength={1000}
          placeholder="记录接种日期或就诊情况" /></label>
        <label className="stacked">喂养注意事项<textarea name="feeding" defaultValue={notes.feeding}
          maxLength={500} rows={3} placeholder="记录家人需要留意的饮食习惯" /></label>
      </section>
    </>
  );
}

export function ProfileForm({ home, pet: initialPet, initialType, habitats, memberCount = 0, today }: {
  home: string; today: string; pet?: Profile; initialType: UnitType; habitats: Habitat[]; memberCount?: number;
}) {
  // 背景刷新只更新服务器数据，不能把旧草稿悄悄换成最新版本号。
  const [pet] = useState(initialPet);
  const [type, setType] = useState(initialType);
  const file = useRef<File | null>(null);
  const legacy = pet && !pet.breed && initialType !== "habitat" ? legacyBreed(pet.species) : undefined;
  const [species, setSpecies] = useState(legacy?.species ?? pet?.species ?? "");
  const [breed, setBreed] = useState(pet?.breed ?? legacy?.name ?? "");
  const editForm = useRef<HTMLFormElement>(null);
  const showPreview = useRef(false);
  const [picking, setPicking] = useState<"species" | "all" | null>(null);
  const [typingSpecies, setTypingSpecies] = useState(!!species && (!isBreedSpecies(species) || species === "其他"));
  const custom = typingSpecies || !species;
  const caption = breedNoun(species);
  const breedSpecies = type !== "habitat" && isBreedSpecies(species) ? species : null;
  const hint = breedSpecies && findBreed(breedSpecies, breed)?.hint;
  const [issue, setIssue] = useState<"name" | "species" | null>(null);
  const { submit, create, pending, error, conflict } = useSubmit();
  const router = useRouter();
  const back = pet ? `/pets/${pet.id}` : "/pets";

  // 短屏上种类选择器往往在第二屏。等弹层恢复原滚动位置后，再展示新头像。
  useLayoutEffect(() => {
    if (picking || !showPreview.current) return;
    showPreview.current = false;
    const form = editForm.current;
    if (form && form.getBoundingClientRect().top < 0) {
      form.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [picking]);

  function changeSpecies(value: string, custom: boolean) {
    if (value !== species) setBreed("");
    setSpecies(value);
    setTypingSpecies(custom);
    if (issue === "species" && value.trim()) setIssue(null);
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    if (file.current) data.set("avatar", file.current);
    data.set("expected_home", home);
    // 只改名字、照片或备注时，保留旧档案原本的物种写法和公开范围。
    if (legacy && species === legacy.species && breed === legacy.name && pet) {
      data.set("species", pet.species);
      data.delete("breed");
    }
    for (const key of ["name", "species"] as const) {
      if (!String(data.get(key) ?? "").trim()) {
        setIssue(key);
        form.querySelector<HTMLInputElement>(`input[name="${key}"]`)?.focus();
        return;
      }
    }
    setIssue(null);
    const done = (id: string) => {
      router.replace(pet ? `/pets/${id}` : `/pets/${id}?setup=1`, { transitionTypes: [pet ? "back" : "forward"] });
    };
    if (pet) {
      data.set("revision", pet.revision);
      submit(`/api/pets/${pet.id}`, "PATCH", data, done);
    } else create("/api/pets", data, done);
  }

  return (
    <>
      <header className="form-toolbar">
        <div className="pet-form-heading">
          <Link href={back} transitionTypes={["back"]} aria-label={pet ? "返回档案详情" : "返回档案列表"}>
            <ArrowLeft aria-hidden="true" size={26} />
          </Link>
          <h1>{pet ? "编辑档案" : "新建档案"}</h1>
          <button type="submit" className="pet-btn" form="pet-profile" disabled={pending}>{pending ? "保存中…" : "保存"}</button>
        </div>
        {error && <p className="form-error" role="alert">{error}
          {conflict && pet && <button type="button" className="reload-profile" onClick={() => window.location.reload()}>重新载入档案</button>}
        </p>}
      </header>
      <form ref={editForm} id="pet-profile" className="pet-form" onSubmit={save} noValidate aria-busy={pending}>
        <fieldset disabled={pending} className="pet-stack">
          <PhotoField onPhoto={(next) => { file.current = next; }} type={type} species={species} breed={breed} initial={pet?.avatar_url} memberCount={memberCount} />
          <input type="hidden" name="previous_habitat_id" value={pet?.current_habitat_id ?? ""} />
          <div>
            <label className="profile-name">名称<input name="name" maxLength={50} required defaultValue={pet?.name}
              aria-invalid={issue === "name"} aria-describedby={issue === "name" ? "name-error" : undefined}
              onChange={(e) => { if (issue === "name" && e.target.value.trim()) setIssue(null); }}
              placeholder={type === "habitat" ? "如客厅 60 厘米草缸" : type === "group" ? "如灯鱼群" : "如年糕"} /></label>
            {issue === "name" && <p id="name-error" className="form-error" role="alert">请填写名称。</p>}
          </div>
          <div>
            <p className={pet ? "field-name" : "sr-only"} id="type-label">类型{pet && <small>建档后固定</small>}</p>
            <input type="hidden" name="unit_type" value={type} />
            <div className="type-choices" role="group" aria-labelledby="type-label">
              {Object.entries(unitTypes).map(([value, label]) =>
                <button key={value} type="button" aria-pressed={value === type}
                  disabled={!!pet} onClick={() => setType(value as UnitType)}>{label}</button>)}
            </div>
          </div>
          <div className="pet-kind">
            <div className="species-heading">
              <p id="species-label">物种</p>
              {type !== "habitat" && <button type="button" aria-haspopup="dialog" onClick={() => setPicking("all")}>
                <Image src="/friends/lens.webp" width={21} height={21} unoptimized alt="" />按名字找
              </button>}
            </div>
            <div className="species-choices" role="group" aria-labelledby="species-label">
              {speciesOptions.map((value) => (
                <button type="button" key={value}
                  aria-pressed={(typingSpecies ? "其他" : species) === value}
                  onClick={() => changeSpecies(value === "其他" && typingSpecies ? species : value, value === "其他")}>
                  <Image src={`/friends/${speciesArt[value]}.webp`} alt="" unoptimized loading="eager"
                    draggable={false} width={70} height={60} />
                  {value}
                </button>
              ))}
            </div>
            {custom ? (
              <input id="species" aria-label="自定义物种" name="species" value={species} required maxLength={40}
                aria-invalid={issue === "species"} aria-describedby={issue === "species" ? "species-error" : undefined}
                onFocus={(e) => { if (species === "其他") e.currentTarget.select(); }}
                onChange={(e) => changeSpecies(e.target.value, true)} placeholder="也可以自己填写物种" />
            ) : <input type="hidden" name="species" value={species} />}
            {issue === "species" && <p id="species-error" className="form-error" role="alert">请选择或填写物种。</p>}
          </div>
          {breedSpecies ? (
            <div>
              <input type="hidden" name="breed" value={breed} />
              <button type="button" className="breed-trigger" aria-label={pickerTitle(breedSpecies)}
                aria-haspopup="dialog" aria-describedby="breed-value" onClick={() => setPicking("species")}>
                <strong className="breed-label">{caption}</strong>
                <span id="breed-value" data-empty={!breed || undefined}>
                  {breed || `${pickerTitle(breedSpecies)}（选填）`}{hint && <small>（{hint}）</small>}
                </span>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
            </div>
          ) : type !== "habitat" && species.trim() ? (
            <label className="profile-name">种类<input name="breed" value={breed} maxLength={40}
              onChange={(e) => setBreed(e.currentTarget.value)} placeholder="写下你熟悉的叫法（选填）" /></label>
          ) : null}
          {type !== "habitat" && (habitats.length ?
            <label className="habitat-field"><span>所属环境</span>
              <select name="current_habitat_id" defaultValue={pet?.current_habitat_id ?? ""}>
                <option value="">暂不绑定（选填）</option>
                {habitats.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </label> :
            <div className="habitat-field no-habitat">
              <input type="hidden" name="current_habitat_id" value="" />
              <Image src="/friends/house.webp" alt="" width={24} height={24} unoptimized />
              建好环境档案后，可以再来绑定
            </div>)}
          <PetBasics key={type} type={type} species={species} profile={pet} today={today} />
          <ProfileNotes pet={pet} species={species} />
          <button type="submit" className="pet-btn wide">{pending ? "正在保存…" : "保存档案"}</button>
        </fieldset>
      </form>
      {picking && (
        <BreedPicker species={picking === "all" ? null : breedSpecies} value={breed} close={() => setPicking(null)}
          choose={(value, group) => {
            if (group) changeSpecies(group, group === "其他");
            showPreview.current = !!value;
            setBreed(value);
            setPicking(null);
          }} />
      )}
    </>
  );
}
