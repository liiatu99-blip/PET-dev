import Image from "next/image";
import { Player } from "./motion/player";

export function Brand() {
  return <Image src="/pet-wordmark.webp" width={320} height={149}
    alt="PET" className="brand" unoptimized loading="eager" />;
}

const scenes = {
  login: ["/pet-login.webp", 968, 726, "PET，小狗驮着字母和红鸟，跑过开花的草地"],
  family: ["/pet-family.webp", 816, 612, "小狗、小猫和红鸟住到同一个屋檐下"],
  care: ["/pet-care.webp", 822, 542, "红鸟给睡熟的小狗和猫盖被子"],
  pets: ["/pet-archive.webp", 560, 489, "红鸟叼来一张纸，蓝猫翻进档案盒，露出两只后爪"],
  walks: ["/pet-walk.webp", 880, 447, "红鸟叼着牵引绳，跟着小狗飞奔"],
  sniff: ["/pet-sniff.webp", 390, 326, "小狗低头找，瓢虫在它尾巴上"],
  seek: ["/pet-seek.webp", 380, 344, "猫咪钻进箱子找，瓢虫在它尾巴上"],
  profile: ["/pet-mirror.webp", 797, 591, "猫咪和镜子里的自己击掌，红鸟在旁边看"],
} as const;

export function Scene({ name }: { name: keyof typeof scenes }) {
  const [src, width, height, alt] = scenes[name];
  return <Player name={name} src={src} width={width} height={height} alt={alt} />;
}
