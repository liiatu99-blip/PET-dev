import { smooth, turn } from "./timing";

export type Point = [x: number, y: number];
type Box = [x: number, y: number, width: number, height: number];
export type Frame = (time: number, tap: { age: number; x: number; y: number }, hideEyes: boolean) => void;

export function around(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, draw: () => void) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.translate(-x, -y);
  draw();
  ctx.restore();
}

const props = {
  wing: [59, 50, 170, 155],
  note: [290, 43, 168, 179],
  bubble: [50, 275, 174, 171],
  heart: [277, 275, 181, 173],
} satisfies Record<string, Box>;

export type Drawing = ReturnType<typeof drawing>;

export function drawing(ctx: CanvasRenderingContext2D, art: CanvasImageSource, extras: HTMLImageElement) {
  // 坐标沿用原稿。首次解码时按关节分层，每帧只画各部件，不反复做路径裁切。
  function piece([x, y, w, h]: Box, pivot?: Point, outline?: string, omit?: string) {
    const layer = document.createElement("canvas");
    layer.width = w;
    layer.height = h;
    const ink = layer.getContext("2d")!;
    ink.translate(-x, -y);
    if (outline) ink.clip(new Path2D(outline));
    ink.drawImage(art, 0, 0);
    if (omit) {
      ink.globalCompositeOperation = "destination-out";
      ink.fill(new Path2D(omit));
    }
    const [cx, cy] = pivot ?? [x + w / 2, y + h / 2];
    return (dx = 0, dy = 0, angle = 0, size = 1) => {
      if (size <= 0) return;
      if (!angle && size === 1) {
        ctx.drawImage(layer, x + dx, y + dy);
        return;
      }
      ctx.save();
      ctx.translate(cx + dx, cy + dy);
      ctx.rotate(angle);
      ctx.scale(size, size);
      ctx.drawImage(layer, x - cx, y - cy);
      ctx.restore();
    };
  }

  // 关节抬起会露出原画里被挡住的地方，取同一张画的蜡笔笔触填在后面。
  function swatch([x, y, w, h]: Box) {
    const chip = document.createElement("canvas");
    chip.width = w;
    chip.height = h;
    chip.getContext("2d")!.drawImage(art, x, y, w, h, 0, 0, w, h);
    return ctx.createPattern(chip, "repeat")!;
  }

  function seam(path: string, ink: CanvasPattern | string, width: number) {
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = width;
    ctx.strokeStyle = ink;
    ctx.stroke(new Path2D(path));
  }

  function prop(kind: keyof typeof props, x: number, y: number, width: number, angle = 0, flip = false) {
    if (width < 1) return;
    const [sx, sy, w, h] = props[kind];
    const height = h * width / w;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.rotate(angle);
    const wing = kind === "wing";
    ctx.drawImage(extras, sx, sy, w, h, -width * (wing ? .13 : .5), -height * (wing ? .84 : .5), width, height);
    ctx.restore();
  }

  // 小鸟的翅膀由肩向外展开，振翅时留出一次下拍和一次回收。
  function flutter(t: number, x: number, y: number, width: number, flip = false) {
    if (t < 0 || t > .88) return;
    const open = smooth(t / .16) * smooth((.88 - t) / .24);
    prop("wing", x, y, width * open, .32 + .66 * Math.cos(turn * t * 3), flip);
  }

  function reply(t: number, x: number, y: number, size: number, kind: "heart" | "note" = "heart", side = 1) {
    if (t < 0 || t >= 1.06) return;
    for (let i = 0; i < 2; i++) {
      const a = smooth((t - .105 * i) / (.85 + .1 * i));
      const u = 1 - (1 - a) ** 2;
      const show = smooth(a * 10) * smooth((1 - a) * 3.2);
      const dx = (i ? .96 : -.35) * u + .18 * Math.sin(turn * a);
      prop(kind, x + side * size * dx, y - size * (i ? 1.35 : 2.2) * u,
        size * show * (i ? .6 : 1), dx * .32 * side);
    }
  }

  return { ctx, piece, swatch, seam, prop, flutter, reply };
}
