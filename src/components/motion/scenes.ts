import { drawing, type Frame } from "./drawing";
import { family, pets, profile } from "./friends";
import { login, walks } from "./run";
import { care } from "./rest";
import { seek, sniff } from "./search";

const scenes = { family, pets, profile, walks, care, seek, sniff };
export type SceneName = keyof typeof scenes | "login";

async function image(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

export async function prepare(name: SceneName, canvas: HTMLCanvasElement, poster: HTMLImageElement): Promise<Frame> {
  const [props, privacy] = await Promise.all([
    image("/pet-motion.webp"), name === "login" ? image("/pet-privacy.webp") : null, poster.decode(),
  ]);
  const ctx = canvas.getContext("2d")!;
  // 上下留出腾空和落地的空间，原画的坐标和页面占位保持不变。
  const top = (canvas.height - poster.naturalHeight) / 2;
  ctx.setTransform(1, 0, 0, 1, 0, top);
  // 切页时，WebKit 的异步图片有时还没画出第一帧。先冻结完整像素再裁切各层。
  const bitmap = typeof createImageBitmap === "function" ? await createImageBitmap(poster) : null;
  let draw: Frame;
  try {
    const art = drawing(ctx, bitmap ?? poster, props);
    draw = name === "login" ? login(art, privacy!) : scenes[name](art);
  } finally {
    // 场景只保留已裁切的部件，不持有整张位图。
    bitmap?.close();
  }
  return (time, tap, hidden) => {
    ctx.clearRect(0, -top, canvas.width, canvas.height);
    draw(time, tap, hidden);
  };
}
