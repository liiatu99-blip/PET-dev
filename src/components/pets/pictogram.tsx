import type { RecordType } from "@/lib/pets/model";

// 图标在 pet-tasks.webp 中按四列排放，保留和实物相同的蜡笔笔触。
const pictures = [
  "meal", "dinner", "leash", "temperature",
  "water", "clean", "notes", "check",
  "measure", "emptyTank", "public", "private",
] as const;

type TaskIcon = "hay" | "weight" | "drink" | "first-aid" | "sprinkle" | "feather";
export type Picture = typeof pictures[number] | TaskIcon;

function isTaskIcon(name: Picture): name is TaskIcon {
  return !pictures.some((item) => item === name);
}

export function Pictogram({ name }: { name: Picture }) {
  if (isTaskIcon(name)) {
    return <span className="pictogram task-icon" aria-hidden="true" data-picture={name}
      style={{ backgroundImage: `url(/friends/${name}.webp)` }} />;
  }
  const index = pictures.indexOf(name);
  return <span className="pictogram" aria-hidden="true" data-picture={name}
    style={{ backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 50}%` }} />;
}

const fieldPictures = { boolean: "check", number: "measure", text: "notes" } as const;

export function taskPicture(title: string, type: RecordType | null): Picture {
  if (/牧草/.test(title)) return "hay";
  if (/体重/.test(title)) return "weight";
  if (/饮水/.test(title)) return "drink";
  if (/疫苗|体检|驱虫|用药|病历|复查/.test(title)) return "first-aid";
  if (/喷水|浇水|喷雾|加湿/.test(title)) return "sprinkle";
  if (/羽毛|换羽|理羽/.test(title)) return "feather";
  if (/喂粮|喂食|进食/.test(title)) return /晚|夜/.test(title) ? "dinner" : "meal";
  if (/温度|水温/.test(title)) return "temperature";
  if (/换水|补水|湿度/.test(title)) return "water";
  if (/观察|状态/.test(title)) return "notes";
  if (/清洗|清洁|铲屎/.test(title)) return "clean";
  if (/遛|散步/.test(title)) return "leash";
  return fieldPictures[type ?? "boolean"];
}
