import { breeds, normalizeTerm, speciesOptions, type Breed, type BreedSpecies } from "./breeds";
import { phonetic } from "./breed-pinyin";

function indexBreed(breed: Breed) {
  const terms = new Set<string>();
  for (const value of [breed.name, ...breed.aliases, breed.species, breed.section ?? ""]) {
    const term = normalizeTerm(value);
    if (!term) continue;
    terms.add(term);
    if (/[一-鿿]/.test(term)) {
      const parts = phonetic(term);
      terms.add(parts.join(""));
      terms.add(parts.map((part) => part[0]).join(""));
    }
  }
  const spelling = phonetic(breed.name).join("");
  return { breed, terms: [...terms], spelling, letter: spelling[0].toUpperCase() };
}

// 从物种旁的「按名字找」进入时，先搜全目录，不要求用户事先知道分类。
export function breedIndex(species: BreedSpecies | null) {
  const entries = breeds.filter((item) => !species || item.species === species).map(indexBreed);
  const ordered = species ? entries.slice().sort((a, b) => a.spelling.localeCompare(b.spelling, "en")) : entries;
  const letters = [...new Set(ordered.map((item) => item.letter))];
  const sections = [...new Set(entries.flatMap(({ breed }) => breed.section ? [breed.section] : []))];
  const common = species ? entries.slice(0, 12).map((item) => item.breed)
    : speciesOptions.flatMap((group) => breeds.filter((item) => item.species === group)
      .slice(0, group === "水族" || group === "小宠" ? 2 : 1));

  function search(text: string) {
    const query = normalizeTerm(text);
    if (!query) return [];
    const exact: Breed[] = [];
    const prefix: Breed[] = [];
    const partial: Breed[] = [];
    for (const { breed, terms } of entries) {
      if (terms.includes(query)) exact.push(breed);
      else if (terms.some((term) => term.startsWith(query))) prefix.push(breed);
      else if (terms.some((term) => term.includes(query))) partial.push(breed);
    }
    return [...exact, ...prefix, ...partial];
  }

  function browse(filter = "") {
    return ordered.filter((entry) => !filter || (sections.length ? entry.breed.section : entry.letter) === filter).map((entry) => entry.breed);
  }

  return { letters, sections, common, search, browse };
}
