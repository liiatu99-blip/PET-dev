import { breedRows } from "./breed-data";
import { companionRows } from "./companions";

export const speciesOptions = ["犬", "猫", "兔子", "小宠", "鸟类", "水族", "爬宠", "两栖", "虫宠", "其他"] as const;
export type BreedSpecies = typeof speciesOptions[number];
export type Breed = {
  id: string;
  species: BreedSpecies;
  name: string;
  aliases: string[];
  image: string;
  pose?: string;
  hint: string;
  section?: string;
};

export function isBreedSpecies(value: string): value is BreedSpecies {
  return (speciesOptions as readonly string[]).includes(value);
}

export function breedNoun(species: string) {
  return species === "猫" || species === "犬" || species === "兔子" ? "品种" : "种类";
}

export function pickerTitle(species: BreedSpecies) {
  if (species === "犬" || species === "猫") return `选择${species}种`;
  if (species === "其他") return "选择其他伙伴";
  if (species === "鸟类") return "选择鸟的种类";
  return `选择${species}${breedNoun(species)}`;
}

export function normalizeTerm(text: string) {
  return text.normalize("NFKD").toLowerCase().replace(/[\p{M}\s·'’.-]/gu, "");
}

const exact = new Map<string, Breed>();
const byName = new Map<string, Breed | null>();

function entry(species: BreedSpecies, id: string, name: string, english: string,
  aliases: string, section?: string, pose?: boolean): Breed {
  const breed: Breed = {
    id, name, species, section,
    aliases: [english, ...aliases.split(" ").filter(Boolean)],
    image: `/breeds/${id}.webp`,
    pose: pose ? `/breeds/${id}-pose.webp` : undefined,
    hint: section ? "" : id[1] === "p" ? "花色" : id[1] === "m" && !name.startsWith("混血") ? "混血" : "",
  };
  for (const value of [name, ...breed.aliases]) {
    const key = normalizeTerm(value);
    exact.set(`${species}:${key}`, breed);
    // 同名不同物种（例如「串串」）不能拿来推断旧档案。
    const previous = byName.get(key);
    byName.set(key, previous === undefined || previous === breed ? breed : null);
  }
  return breed;
}

export const breeds: Breed[] = breedRows.map(([id, name, en, aliases, pose]) =>
  entry(id.startsWith("d") ? "犬" : "猫", id, name, en, aliases, undefined, pose));

for (const species of speciesOptions) {
  if (species === "犬" || species === "猫") continue;
  for (const row of companionRows[species]) breeds.push(entry(species, ...row));
}

// 只允许目录里的编号解析成图片地址。自填内容仅作文字显示。
export function findBreed(species: BreedSpecies, value: string) {
  return exact.get(`${species}:${normalizeTerm(value)}`);
}

export function legacyBreed(species: string) {
  if (!isBreedSpecies(species)) return byName.get(normalizeTerm(species)) ?? undefined;
}

export function profileBreed(species: string, breed: string | null) {
  if (isBreedSpecies(species)) return findBreed(species, breed ?? "");
  return !breed ? legacyBreed(species) : undefined;
}

export function breedError(species: string, value: string) {
  const label = breedNoun(species);
  if (!value.trim()) return `请填写${label}名称。`;
  if (/\p{Cc}/u.test(value) || Array.from(value).length > 40) return `请填写 40 个字以内的单行${label}名。`;
  if (!isBreedSpecies(species) || findBreed(species, value)) return;
  const other = legacyBreed(value);
  if (other && other.species !== "其他") {
    return `“${value}”在${other.species}里，请检查物种。`;
  }
}
